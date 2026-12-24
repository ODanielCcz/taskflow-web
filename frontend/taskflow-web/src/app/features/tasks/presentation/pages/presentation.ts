import { daysFrom } from '@shared/calendar';
import { Listing } from '../../application/tasks';
import { Task } from '../../domain/task';
import { View } from '@core/navigation';

interface ViewFilters {
  today: string;
  day: string;
  query: string;
  priority: string;
  projectId?: string;
  tag?: string;
}

export function listingFor(
  view: View,
  { today, day, query, priority, projectId, tag }: ViewFilters,
): Listing {
  const calendar = view === 'calendario' ? day : undefined;
  return {
    today,
    summaryOnly: view === 'estadisticas',
    calendar,
    filter: {
      q: query.trim(),
      projectId: projectId === 'none' ? undefined : projectId,
      unassigned: projectId === 'none',
      tag,
      priority,
      trash: view === 'papelera',
      agenda: view === 'hoy' ? today : undefined,
      after: view === 'proximas' ? today : undefined,
      status: view === 'proximas' ? 'PENDING' : view === 'completadas' ? 'COMPLETED' : undefined,
      on: calendar,
    },
  };
}

export function newTaskDate(view: View, today: string, day: string) {
  if (view === 'calendario') return day;
  return view === 'proximas' ? daysFrom(today, 1) : today;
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
