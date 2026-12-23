import { Task } from '../application/tasks';

export const titles = {
  hoy: 'Hoy',
  tareas: 'Mis tareas',
  proximas: 'Próximas',
  completadas: 'Completadas',
  tablero: 'Tablero',
  calendario: 'Calendario',
  estadisticas: 'Estadísticas',
  papelera: 'Papelera',
};
export type View = keyof typeof titles;
export { key } from '../../shared/calendar';
export function label(date: string | null) {
  return date
    ? new Date(date + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
    : 'Sin fecha';
}
export function sections(rows: Task[], view: View, today: string) {
  const pending = rows.filter((t) => t.status === 'PENDING'),
    done = rows.filter((t) => t.status === 'COMPLETED');
  if (view === 'hoy')
    return [
      { name: 'Vencidas', rows: pending.filter((t) => t.dueDate && t.dueDate < today) },
      { name: 'Hoy', rows: pending.filter((t) => t.dueDate === today) },
      { name: 'Sin fecha', rows: pending.filter((t) => !t.dueDate) },
      { name: 'Completadas', rows: done.filter((t) => t.dueDate === today) },
    ].filter((s) => s.rows.length);
  if (view === 'proximas')
    return [
      {
        name: 'Por fecha',
        rows: pending
          .filter((t) => t.dueDate && t.dueDate > today)
          .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))),
      },
    ];
  return [{ name: 'Resultados', rows: view === 'completadas' ? done : rows }];
}
export function matches(t: Task, text: string) {
  return [t.title, t.description, t.category, ...t.tags]
    .join(' ')
    .toLowerCase()
    .includes(text.trim().toLowerCase());
}

export function listCounts(rows: Task[], today: string) {
  const count = (view: View) => sections(rows, view, today).reduce((n, g) => n + g.rows.length, 0);
  return {
    hoy: count('hoy'),
    tareas: rows.length,
    proximas: count('proximas'),
    completadas: count('completadas'),
  };
}
