import type { MailMessage } from '../mailer.js';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type When = { date: string; time: string };

export function planChangeTemplate(params: {
  displayName: string;
  title: string;
  url: string;
  /** Cancelación: `before` es el inicio que tenía. Cambios: `before`/`after` son fecha y hora, si cambiaron. */
  cancelled: boolean;
  before: When | null;
  after: When | null;
  location: { before: string | null; after: string | null } | null;
}): Omit<MailMessage, 'to'> {
  const name = params.displayName || 'hola';
  const at = (w: When) => `el ${w.date} a las ${w.time}`;
  const place = (s: string | null) => s || 'sin ubicación';
  const lines = params.cancelled
    ? [`El plan «${params.title}», previsto para ${at(params.before!)}, se canceló.`]
    : [
        `El plan «${params.title}» cambió:`,
        ...(params.after
          ? [`Fecha y hora: ahora ${at(params.after)} (antes, ${at(params.before!)}).`]
          : []),
        ...(params.location
          ? [
              params.location.after
                ? `Ubicación: ahora ${params.location.after} (antes, ${place(params.location.before)}).`
                : `Ubicación: se quitó (antes, ${place(params.location.before)}).`,
            ]
          : []),
      ];
  return {
    subject: params.cancelled
      ? `Plan cancelado: ${params.title}`
      : `Cambios en el plan: ${params.title}`,
    text: [`Hola, ${name}.`, '', ...lines, '', `Ver plan: ${params.url}`].join('\n'),
    html: `<p>Hola, ${escapeHtml(name)}.</p>
${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('\n')}
<p><a href="${escapeHtml(params.url)}">Ver plan</a></p>`,
  };
}
