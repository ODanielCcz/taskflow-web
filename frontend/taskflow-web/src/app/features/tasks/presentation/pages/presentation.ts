import { daysFrom } from '@shared/calendar';
import { Listing } from '../../application/tasks';
import { agendaSlot, Task } from '../../domain/task';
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

export function sections(rows: Task[], view: View, today: string, day = today) {
  if (view === 'hoy') {
    const groups = {
      overdue: { name: 'Vencidas', rows: [] as Task[] },
      today: { name: 'Hoy', rows: [] as Task[] },
      undated: { name: 'Sin fecha', rows: [] as Task[] },
      completed: { name: 'Completadas', rows: [] as Task[] },
    };
    for (const task of rows) {
      const slot = agendaSlot(task, today);
      if (slot && slot !== 'upcoming') groups[slot].rows.push(task);
    }
    return Object.values(groups).filter((group) => group.rows.length);
  }
  if (view === 'proximas') {
    const upcoming = rows.filter((task) => agendaSlot(task, today) === 'upcoming');
    upcoming.sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));
    return upcoming.length ? [{ name: 'Por fecha', rows: upcoming }] : [];
  }
  let results = rows;
  if (view === 'calendario') results = rows.filter((task) => task.dueDate === day);
  if (view === 'completadas') results = rows.filter((task) => task.status === 'COMPLETED');
  return results.length ? [{ name: 'Resultados', rows: results }] : [];
}
