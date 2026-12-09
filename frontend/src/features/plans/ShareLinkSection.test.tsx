import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  json,
  makePlan,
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
});
