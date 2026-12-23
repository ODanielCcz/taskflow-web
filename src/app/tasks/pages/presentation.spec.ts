import { listCounts, key, matches, sections } from './presentation';
import { Task } from '../application/tasks';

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
it('busca etiquetas sin distinguir mayúsculas', () => expect(matches(t, ' TRABAJO ')).toBe(true));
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

it('cuenta los elementos de cada vista sin aplicar filtros de búsqueda', () => {
  expect(
    listCounts(
      [t, { ...t, dueDate: '2026-01-02' }, { ...t, status: 'COMPLETED', dueDate: '2026-01-01' }],
      '2026-01-01',
    ),
  ).toEqual({ hoy: 2, tareas: 3, proximas: 1, completadas: 1 });
});
