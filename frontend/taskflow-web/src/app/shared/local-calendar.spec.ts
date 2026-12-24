import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { signal } from '@angular/core';
import { Preferences } from '@core/preferences';
import { LocalCalendar } from './local-calendar';

const values = signal<{ timeZone: string | null; firstDayOfWeek: 0 | 1 }>({
  timeZone: null,
  firstDayOfWeek: 1,
});
beforeEach(() => {
  values.set({ timeZone: null, firstDayOfWeek: 1 });
  TestBed.configureTestingModule({
    providers: [{ provide: Preferences, useValue: { value: values } }],
  });
});

afterEach(() => {
  TestBed.resetTestingModule();
  vi.useRealTimers();
});

it('actualiza el día en la medianoche local, incluso en un año bisiesto', () => {
  vi.useFakeTimers().setSystemTime(new Date(2028, 1, 28, 23, 59, 59));
  const calendar = TestBed.inject(LocalCalendar);
  expect(calendar.today()).toBe('2028-02-28');
  vi.advanceTimersByTime(1000);
  expect(calendar.today()).toBe('2028-02-29');
  vi.advanceTimersByTime(24 * 60 * 60 * 1000);
  expect(calendar.today()).toBe('2028-03-01');
});

it('vuelve a leer el reloj al regresar de una suspensión y deja de escucharlo al salir', () => {
  vi.useFakeTimers().setSystemTime(new Date(2027, 11, 31, 23));
  const calendar = TestBed.inject(LocalCalendar);
  vi.setSystemTime(new Date(2028, 0, 1, 1));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(calendar.today()).toBe('2028-01-01');
  TestBed.resetTestingModule();
  vi.setSystemTime(new Date(2028, 0, 2, 1));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(calendar.today()).toBe('2028-01-01');
});

it('cambia de zona y acomoda la primera columna sin alterar instantes almacenados', () => {
  const instant = '2028-03-01T02:30:00Z';
  vi.useFakeTimers().setSystemTime(new Date(instant));
  values.set({ timeZone: 'America/Mexico_City', firstDayOfWeek: 0 });
  const calendar = TestBed.inject(LocalCalendar);
  expect(calendar.today()).toBe('2028-02-29');
  expect(calendar.instant(instant)).toBe('29/02/2028 20:30');
  expect(calendar.dateTimeInput(instant)).toBe('2028-02-29T20:30');
  expect(calendar.weekDays()[0]).toBe('Do');
  values.set({ timeZone: 'Pacific/Kiritimati', firstDayOfWeek: 1 });
  expect(calendar.today()).toBe('2028-03-01');
  expect(calendar.weekDays()[0]).toBe('Lu');
  expect(calendar.instant(instant)).toBe('01/03/2028 16:30');
  expect(calendar.dateTimeInput(instant)).toBe('2028-03-01T16:30');
  expect(calendar.dateTimeInput('2028-03-01T10:01:00Z')).toBe('2028-03-02T00:01');
  expect(calendar.dateTimeInput('inválido')).toBe('');
});

it('calcula la siguiente medianoche incluso en días de 23 y de 25 horas', () => {
  vi.useFakeTimers().setSystemTime(new Date('2026-03-08T05:00:00Z'));
  values.set({ timeZone: 'America/New_York', firstDayOfWeek: 1 });
  const calendar = TestBed.inject(LocalCalendar);
  expect(calendar.today()).toBe('2026-03-08');
  vi.advanceTimersByTime(23 * 3600000 - 1);
  expect(calendar.today()).toBe('2026-03-08');
  vi.advanceTimersByTime(1);
  expect(calendar.today()).toBe('2026-03-09');
  vi.setSystemTime(new Date('2026-11-01T04:00:00Z'));
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(25 * 3600000 - 1);
  expect(calendar.today()).toBe('2026-11-01');
  vi.advanceTimersByTime(1);
  expect(calendar.today()).toBe('2026-11-02');
});
