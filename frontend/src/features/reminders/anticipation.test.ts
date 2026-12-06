import { describe, expect, it } from 'vitest';
import { formatAnticipation, fromMinutes, toMinutes } from './anticipation';

describe('anticipation', () => {
  it('CA-02: convierte cantidad y unidad a minutos', () => {
    expect(toMinutes(45, 'minutes')).toBe(45);
    expect(toMinutes(2, 'hours')).toBe(120);
    expect(toMinutes(30, 'days')).toBe(43200);
  });

  it('R-16: expresa los minutos en la unidad más grande exacta', () => {
    expect(fromMinutes(2880)).toEqual({ amount: 2, unit: 'days' });
    expect(fromMinutes(120)).toEqual({ amount: 2, unit: 'hours' });
    expect(fromMinutes(90)).toEqual({ amount: 90, unit: 'minutes' });
    expect(fromMinutes(0)).toEqual({ amount: 0, unit: 'minutes' });
  });

  it('R-16: el texto lleva singular y plural', () => {
    expect(formatAnticipation(0)).toBe('A la hora exacta');
    expect(formatAnticipation(1)).toBe('1 minuto antes');
    expect(formatAnticipation(15)).toBe('15 minutos antes');
    expect(formatAnticipation(60)).toBe('1 hora antes');
    expect(formatAnticipation(180)).toBe('3 horas antes');
    expect(formatAnticipation(1440)).toBe('1 día antes');
    expect(formatAnticipation(43200)).toBe('30 días antes');
    expect(formatAnticipation(1501)).toBe('1501 minutos antes');
  });
});
