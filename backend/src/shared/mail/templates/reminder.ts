import type { MailMessage } from '../mailer.js';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function reminderTemplate(params: {
  displayName: string;
  title: string;
  date: string;
  time: string;
  url: string;
}): Omit<MailMessage, 'to'> {
  const name = params.displayName || 'hola';
  const line = `Te recordamos tu pendiente «${params.title}», programado para el ${params.date} a las ${params.time}.`;
  return {
    subject: `Recordatorio: ${params.title}`,
    text: [`Hola, ${name}.`, '', line, '', `Ver pendiente: ${params.url}`].join('\n'),
    html: `<p>Hola, ${escapeHtml(name)}.</p>
<p>${escapeHtml(line)}</p>
<p><a href="${escapeHtml(params.url)}">Ver pendiente</a></p>`,
  };
}
