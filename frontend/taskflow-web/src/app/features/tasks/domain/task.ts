export type Priority = 'HIGH' | 'NORMAL' | 'LOW';
export type Recurrence = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export interface Plan {
  projectId?: string | null;
  recurrence?: Recurrence | null;
  priority: Priority;
  dueDate: string | null;
  category: string | null;
  tags: string[];
}
export interface Draft extends Plan {
  title: string;
  description: string | null;
}
export interface Task extends Draft {
  version?: number;
  /** Compatibility with cached snapshots from the previous API. */
  editable?: boolean;
  capabilities?: { edit: boolean; reassign: boolean };
  id: string;
  status: 'PENDING' | 'COMPLETED';
}
export interface Item {
  id: string;
  title: string;
  done: boolean;
}

/** Classify the loaded rows only. Totals across all pages come from the API. */
export function agendaSlot(task: Task, today: string) {
  if (task.status === 'COMPLETED') return task.dueDate === today ? 'completed' : null;
  if (!task.dueDate) return 'undated';
  if (task.dueDate < today) return 'overdue';
  return task.dueDate === today ? 'today' : 'upcoming';
}
