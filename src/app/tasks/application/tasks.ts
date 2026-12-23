export const priorities = { HIGH: 'Alta', NORMAL: 'Normal', LOW: 'Baja' };
export type Priority = keyof typeof priorities;
export interface Plan {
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
  id: string;
  status: 'PENDING' | 'COMPLETED';
}
export interface Item {
  id: string;
  title: string;
  done: boolean;
}
export interface Search {
  q?: string;
  priority?: string;
  status?: string;
  on?: string;
  agenda?: string;
  after?: string;
  trash?: boolean;
}
export interface Listing {
  filter: Search;
  today: string;
  calendar?: string;
  summaryOnly?: boolean;
}
export interface TaskPage {
  items: Task[];
  hasMore: boolean;
}
export interface Stats {
  today: number;
  upcoming: number;
  trash: number;
  priorities: Record<Priority, number>;
  total: number;
  completed: number;
  pending: number;
  overdue: number;
}
export interface Details {
  plan: Plan;
  subtasks: Item[];
}
export abstract class Tasks {
  abstract page(filter: Search, page: number): Promise<TaskPage>;
  abstract month(day: string, filter: Search): Promise<Record<string, number>>;
  abstract stats(today: string): Promise<Stats>;
  abstract details(id: string): Promise<Details>;
  abstract create(data: Draft): Promise<{ id: string }>;
  abstract plan(id: string, data: Plan): Promise<void>;
  abstract rename(id: string, title: string): Promise<void>;
  abstract describe(id: string, description: string | null): Promise<void>;
  abstract complete(id: string): Promise<void>;
  abstract trash(id: string): Promise<void>;
  abstract restore(id: string): Promise<void>;
  abstract add(id: string, title: string): Promise<{ id: string }>;
  abstract check(id: string, item: Item): Promise<void>;
  abstract remove(id: string, item: string): Promise<void>;
}
export function planOf({ priority, dueDate, category, tags }: Plan): Plan {
  return { priority, dueDate, category, tags };
}
