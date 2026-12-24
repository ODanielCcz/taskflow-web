import { key } from '@shared/calendar';
import { sections, listingFor, newTaskDate } from './presentation';
import { Task } from '../../domain/task';

const t: Task = {
  title: 'Revisión',
  id: 'a',
  category: null,
  tags: ['Trabajo'],
  dueDate: null,
  status: 'PENDING',
  description: null,
  priority: 'NORMAL',
};
it('agrupa por fecha sin mezclar próximas', () => {
  const result = sections(
    [
      t,
      { ...t, dueDate: '2025-01-01' },
      { ...t, dueDate: '2026-01-01' },
      { ...t, dueDate: '2027-01-01' },
    ],
    'hoy',
    '2026-01-01',
  );
  expect(result.map((g) => g.name)).toEqual(['Vencidas', 'Hoy', 'Sin fecha']);
  expect(result.flatMap((g) => g.rows)).toHaveLength(3);
});
it('respeta medianoche local', () => expect(key(new Date(2026, 0, 1))).toBe('2026-01-01'));

it('calendario usa el día elegido y próximas usa el día local para filtrar y sugerir fecha', () => {
  const today = '2028-02-28';
  const day = '2028-03-08';
  const args = { today, day, query: ' viaje ', priority: 'HIGH' };
  const calendar = listingFor('calendario', args);
  expect(calendar.filter).toMatchObject({ on: day, q: 'viaje', priority: 'HIGH' });
  expect(calendar.calendar).toBe(day);
  expect(newTaskDate('calendario', today, day)).toBe(day);
  const upcoming = listingFor('proximas', args);
  expect(upcoming.filter).toMatchObject({ after: today, status: 'PENDING' });
  expect(upcoming.filter.on).toBeUndefined();
  expect(newTaskDate('proximas', today, day)).toBe('2028-02-29');
  expect(listingFor('hoy', args).filter.agenda).toBe(today);
  expect(listingFor('papelera', args).filter.trash).toBe(true);
  expect(listingFor('completadas', args).filter.status).toBe('COMPLETED');
  expect(listingFor('estadisticas', args).summaryOnly).toBe(true);
});
