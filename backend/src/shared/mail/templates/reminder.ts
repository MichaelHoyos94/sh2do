import type { MailMessage } from '../mailer.js';

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function reminderTemplate(params: {
  target: 'task' | 'plan';
  displayName: string;
  title: string;
  date: string;
  time: string;
  url: string;
}): Omit<MailMessage, 'to'> {
  const name = params.displayName || 'hola';
  const isPlan = params.target === 'plan';
  const line = isPlan
    ? `Te recordamos el plan «${params.title}», que empieza el ${params.date} a las ${params.time}.`
    : `Te recordamos tu pendiente «${params.title}», programado para el ${params.date} a las ${params.time}.`;
  const linkText = isPlan ? 'Ver plan' : 'Ver pendiente';
  return {
    subject: `Recordatorio: ${params.title}`,
    text: [`Hola, ${name}.`, '', line, '', `${linkText}: ${params.url}`].join('\n'),
    html: `<p>Hola, ${escapeHtml(name)}.</p>
<p>${escapeHtml(line)}</p>
<p><a href="${escapeHtml(params.url)}">${linkText}</a></p>`,
  };
}
