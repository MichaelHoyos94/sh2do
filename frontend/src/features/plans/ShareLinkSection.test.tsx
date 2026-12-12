import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  json,
  makePlan,
  empty,
  makeSession,
  mockApi,
  problem,
  renderApp,
  verifiedSession,
} from '@/test/utils';

const URL_ = 'http://localhost:5173/p/3q2-7wAbCdEfGhIjKlMnOpQrStUvWxYz0123456789A';
const created = () => json(201, { url: URL_, createdAt: '2026-12-08T15:00:00.000Z' });
const noLink = () => json(200, { shareLink: null });

afterEach(() => vi.restoreAllMocks());

describe('ShareLinkSection', () => {
  it('CA-01: "Obtener enlace" muestra la URL en un campo de solo lectura con el aviso de una sola vez', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      'GET /plans/5/share-link': noLink,
      'POST /plans/5/share-link': created,
    });
    const { user } = renderApp('/plans/5');

    expect(
      await screen.findByText('Genera un enlace para que tus amigos vean el plan.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Obtener enlace' }));

    const field = await screen.findByLabelText<HTMLInputElement>('Enlace para compartir');
    expect(field).toHaveValue(URL_);
    expect(field).toHaveAttribute('readonly');
    // QA M-1: el foco no se pierde al desaparecer "Obtener enlace"; pasa al campo, que queda seleccionado.
    expect(field).toHaveFocus();
    expect(field.selectionEnd! - field.selectionStart!).toBe(URL_.length);
    expect(
      screen.getByText('Copia el enlace ahora: por seguridad no se volverá a mostrar.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Obtener enlace' })).not.toBeInTheDocument();
  });

  it('CA-01: "Copiar enlace" copia la URL y anuncia "Enlace copiado."', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      'POST /plans/5/share-link': created,
    });
    const { user } = renderApp('/plans/5');
    const writeText = vi.spyOn(navigator.clipboard, 'writeText');

    await user.click(await screen.findByRole('button', { name: 'Obtener enlace' }));
    await user.click(await screen.findByRole('button', { name: 'Copiar enlace' }));

    expect(writeText).toHaveBeenCalledWith(URL_);
    expect(await screen.findByText('Enlace copiado.')).toHaveAttribute('role', 'status');
  });

  it('si el portapapeles falla, pide copiar a mano', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      'POST /plans/5/share-link': created,
    });
    const { user } = renderApp('/plans/5');
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denegado'));

    await user.click(await screen.findByRole('button', { name: 'Obtener enlace' }));
    await user.click(await screen.findByRole('button', { name: 'Copiar enlace' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo copiar. Selecciona el enlace y cópialo a mano.',
    );
    expect(screen.queryByText('Enlace copiado.')).not.toBeInTheDocument();
  });

  it('CA-01: con enlace existente muestra el aviso con la fecha en la zona del perfil y sin botón', async () => {
    mockApi({
      'POST /auth/refresh': () =>
        json(200, makeSession({ emailVerified: true, timezone: 'Asia/Tokyo' })),
      'GET /plans/5': () => json(200, makePlan()),
      'GET /plans/5/share-link': () =>
        json(200, { shareLink: { createdAt: '2026-12-08T15:00:00.000Z' } }),
    });
    renderApp('/plans/5');

    // 15:00 UTC son las 00:00 del 9 de diciembre en Tokio.
    expect(
      await screen.findByText(/Este plan ya tiene un enlace para compartir, creado el 9 dic 2026/),
    ).toHaveTextContent('Por seguridad, la URL solo se muestra al generarla.');
    expect(screen.queryByRole('button', { name: 'Obtener enlace' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Enlace para compartir')).not.toBeInTheDocument();
  });

  it('un plan cerrado sin enlace no se puede compartir y no ofrece el botón', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan({ state: 'cancelled' })),
      'GET /plans/5/share-link': noLink,
    });
    renderApp('/plans/5');

    expect(
      await screen.findByText('Un plan cancelado o finalizado no se puede compartir.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Obtener enlace' })).not.toBeInTheDocument();
  });

  it('un 409 al generar muestra el mensaje y refresca el estado del enlace', async () => {
    let link: { createdAt: string } | null = null;
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      'GET /plans/5/share-link': () => json(200, { shareLink: link }),
      'POST /plans/5/share-link': () => {
        link = { createdAt: '2026-12-08T15:00:00.000Z' };
        return problem(409, 'SHARE_LINK_EXISTS', 'Este plan ya tiene un enlace para compartir.');
      },
    });
    const { user } = renderApp('/plans/5');

    await user.click(await screen.findByRole('button', { name: 'Obtener enlace' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Este plan ya tiene un enlace para compartir.',
    );
    expect(await screen.findByText(/creado el/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Obtener enlace' })).not.toBeInTheDocument();
  });

  it('si no puede consultar el enlace muestra el error', async () => {
    mockApi({
      'POST /auth/refresh': verifiedSession,
      'GET /plans/5': () => json(200, makePlan()),
      'GET /plans/5/share-link': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
    });
    renderApp('/plans/5');

    expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
  });

  describe('revocar y regenerar (STD-24)', () => {
    const existing = () =>
      json(200, { shareLink: { createdAt: '2026-12-08T15:00:00.000Z' } });

    it('CA-02: revocar pide confirmación, avisa con foco y vuelve a "Obtener enlace"', async () => {
      let link = true;
      const revoke = vi.fn(() => {
        link = false;
        return empty(204);
      });
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'GET /plans/5/share-link': () => (link ? existing() : noLink()),
        'DELETE /plans/5/share-link': revoke,
      });
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Revocar enlace' }));
      const dialog = await screen.findByRole('alertdialog', { name: '¿Revocar el enlace?' });
      expect(dialog).toHaveTextContent(
        'Quienes ya respondieron conservan su respuesta y el acceso desde Mis planes.',
      );
      expect(revoke).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: 'Sí, revocar' }));

      const notice = await screen.findByText('Enlace revocado: ya no funciona.');
      expect(notice).toHaveAttribute('role', 'status');
      expect(notice).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Obtener enlace' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Revocar enlace' })).not.toBeInTheDocument();
    });

    it('CA-02: "Volver" en la confirmación no llama a la API', async () => {
      const revoke = vi.fn(() => empty(204));
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'GET /plans/5/share-link': existing,
        'DELETE /plans/5/share-link': revoke,
      });
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Revocar enlace' }));
      await user.click(await screen.findByRole('button', { name: 'Volver' }));

      expect(revoke).not.toHaveBeenCalled();
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Revocar enlace' })).toBeInTheDocument();
    });

    it('un error al revocar se muestra en una alerta y el enlace sigue vigente', async () => {
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'GET /plans/5/share-link': existing,
        'DELETE /plans/5/share-link': () => problem(500, 'INTERNAL_ERROR', 'Error interno.'),
      });
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Revocar enlace' }));
      await user.click(await screen.findByRole('button', { name: 'Sí, revocar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Error interno.');
      expect(screen.queryByText('Enlace revocado: ya no funciona.')).not.toBeInTheDocument();
      // Sin resultado que tome el foco, vuelve al botón que abrió el diálogo.
      await waitFor(() => expect(screen.getByRole('button', { name: 'Revocar enlace' })).toHaveFocus());
    });

    it('tras revocar un enlace recién generado no queda ninguna URL a la vista', async () => {
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'POST /plans/5/share-link': created,
        'DELETE /plans/5/share-link': () => empty(204),
      });
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Obtener enlace' }));
      await screen.findByLabelText('Enlace para compartir');
      await user.click(screen.getByRole('button', { name: 'Revocar enlace' }));
      await user.click(await screen.findByRole('button', { name: 'Sí, revocar' }));

      expect(await screen.findByText('Enlace revocado: ya no funciona.')).toBeInTheDocument();
      expect(screen.queryByLabelText('Enlace para compartir')).not.toBeInTheDocument();
      expect(screen.queryByDisplayValue(URL_)).not.toBeInTheDocument();
    });

    it('CA-03: regenerar pide confirmación y muestra la URL nueva con "Copiar enlace"', async () => {
      const NEW_URL = 'http://localhost:5173/p/NUEVO-token-0123456789abcdefghijklmnopqrstuvwxyz';
      const regenerate = vi.fn(() =>
        json(201, { url: NEW_URL, createdAt: '2026-12-09T10:00:00.000Z' }),
      );
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'GET /plans/5/share-link': existing,
        'POST /plans/5/share-link/regenerate': regenerate,
      });
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Generar enlace nuevo' }));
      const dialog = await screen.findByRole('alertdialog', { name: '¿Generar un enlace nuevo?' });
      expect(regenerate).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: 'Sí, generar nuevo' }));

      expect(await screen.findByLabelText('Enlace para compartir')).toHaveValue(NEW_URL);
      expect(screen.getByRole('button', { name: 'Copiar enlace' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Revocar enlace' })).toBeInTheDocument();
    });

    it('regenerar sobre un enlace recién creado reemplaza la URL anterior', async () => {
      const NEW_URL = 'http://localhost:5173/p/NUEVO-token-0123456789abcdefghijklmnopqrstuvwxyz';
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'POST /plans/5/share-link': created,
        'POST /plans/5/share-link/regenerate': () =>
          json(201, { url: NEW_URL, createdAt: '2026-12-09T10:00:00.000Z' }),
      });
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Obtener enlace' }));
      await user.click(await screen.findByRole('button', { name: 'Generar enlace nuevo' }));
      await user.click(await screen.findByRole('button', { name: 'Sí, generar nuevo' }));

      // QA m2: el campo se vuelve a montar con la URL nueva, enfocado y seleccionado.
      const field = await screen.findByDisplayValue<HTMLInputElement>(NEW_URL);
      expect(screen.queryByDisplayValue(URL_)).not.toBeInTheDocument();
      expect(field).toHaveFocus();
      expect(field.selectionEnd! - field.selectionStart!).toBe(NEW_URL.length);
    });

    it('QA M1: "Enlace copiado." no se arrastra a la URL nueva tras regenerar', async () => {
      const NEW_URL = 'http://localhost:5173/p/NUEVO-token-0123456789abcdefghijklmnopqrstuvwxyz';
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'GET /plans/5/share-link': noLink,
        'POST /plans/5/share-link': created,
        'POST /plans/5/share-link/regenerate': () =>
          json(201, { url: NEW_URL, createdAt: '2026-12-09T10:00:00.000Z' }),
      });
      vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Obtener enlace' }));
      await user.click(await screen.findByRole('button', { name: 'Copiar enlace' }));
      expect(await screen.findByText('Enlace copiado.')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Generar enlace nuevo' }));
      await user.click(await screen.findByRole('button', { name: 'Sí, generar nuevo' }));

      await screen.findByDisplayValue(NEW_URL);
      expect(screen.queryByText('Enlace copiado.')).not.toBeInTheDocument();
    });

    it('un plan cerrado con enlace solo ofrece "Revocar enlace"', async () => {
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan({ state: 'cancelled' })),
        'GET /plans/5/share-link': existing,
      });
      renderApp('/plans/5');

      expect(await screen.findByRole('button', { name: 'Revocar enlace' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Generar enlace nuevo' })).not.toBeInTheDocument();
    });

    it('un 409 al regenerar muestra el mensaje y refresca el estado', async () => {
      mockApi({
        'POST /auth/refresh': verifiedSession,
        'GET /plans/5': () => json(200, makePlan()),
        'GET /plans/5/share-link': existing,
        'POST /plans/5/share-link/regenerate': () =>
          problem(409, 'PLAN_CANCELLED', 'El plan está cancelado.'),
      });
      const { user } = renderApp('/plans/5');

      await user.click(await screen.findByRole('button', { name: 'Generar enlace nuevo' }));
      await user.click(await screen.findByRole('button', { name: 'Sí, generar nuevo' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('El plan está cancelado.');
    });
  });
});
