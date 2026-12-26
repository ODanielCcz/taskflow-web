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
it('separa próximas, hoy y completadas y aplica el día elegido sin alterar las filas', () => {
  const today = '2028-02-29';
  const completed = { ...t, status: 'COMPLETED' as const, dueDate: today };
  const later = { ...t, dueDate: '2028-03-02' };
  const tomorrow = { ...t, dueDate: '2028-03-01' };
  const rows = [completed, later, tomorrow, { ...completed, dueDate: '2028-02-28' }];
  expect(sections(rows, 'hoy', today)).toEqual([{ name: 'Completadas', rows: [completed] }]);
  expect(sections(rows, 'proximas', today)[0]?.rows).toEqual([tomorrow, later]);
  expect(sections(rows, 'calendario', today, later.dueDate)[0]?.rows).toEqual([later]);
  expect(sections(rows, 'calendario', today, '2028-03-03')).toEqual([]);
  expect(sections(rows, 'tareas', today)[0]?.rows).toBe(rows);
  expect(rows[1]).toBe(later);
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
