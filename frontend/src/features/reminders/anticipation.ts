export const MAX_REMINDERS = 3;
export const MAX_MINUTES = 43200; // 30 días (D-07)

export type Unit = 'minutes' | 'hours' | 'days';

export const UNIT_MINUTES: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };
export const UNIT_LABELS: Record<Unit, string> = {
  minutes: 'minutos',
  hours: 'horas',
  days: 'días',
};

export const PRESETS = [
  { minutes: 15, label: '15 minutos antes' },
  { minutes: 60, label: '1 hora antes' },
  { minutes: 1440, label: '1 día antes' },
] as const;

export const toMinutes = (amount: number, unit: Unit) => amount * UNIT_MINUTES[unit];

/** La unidad más grande que expresa la anticipación sin decimales. */
export function fromMinutes(minutes: number): { amount: number; unit: Unit } {
  if (minutes > 0 && minutes % 1440 === 0) return { amount: minutes / 1440, unit: 'days' };
  if (minutes > 0 && minutes % 60 === 0) return { amount: minutes / 60, unit: 'hours' };
  return { amount: minutes, unit: 'minutes' };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many} antes`;

export function formatAnticipation(minutes: number) {
  if (minutes === 0) return 'A la hora exacta';
  const { amount, unit } = fromMinutes(minutes);
  if (unit === 'days') return plural(amount, 'día', 'días');
  if (unit === 'hours') return plural(amount, 'hora', 'horas');
  return plural(amount, 'minuto', 'minutos');
}
