import type { Draft, Item, Plan, Priority, Task } from '../domain/task';

export interface Search {
  projectId?: string;
  unassigned?: boolean;
  tag?: string;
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
export type CounterQuery = Pick<Search, 'projectId' | 'unassigned' | 'tag'> & { day: string };
export type CalendarQuery = CounterQuery & Pick<Search, 'q' | 'priority'>;

export function overviewFor({ today, calendar, filter }: Listing) {
  const { projectId, unassigned, tag, q, priority } = filter;
  const scope = { projectId, unassigned, tag };
  return {
    counters: { day: today, ...scope },
    month: calendar ? { day: calendar.slice(0, 8) + '01', ...scope, q, priority } : undefined,
  };
}

export function sameQuery(previous: CalendarQuery | undefined, next: CalendarQuery) {
  return (
    previous?.day === next.day &&
    previous.projectId === next.projectId &&
    previous.unassigned === next.unassigned &&
    previous.tag === next.tag &&
    previous.q === next.q &&
    previous.priority === next.priority
  );
}

export interface TaskPage {
  items: Task[];
  hasMore: boolean;
  nextCursor?: string | null;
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
  task?: Task;
  plan: Plan;
  subtasks: Item[];
}
export class TaskConflict extends Error {}
export class TaskCursorRejected extends Error {}

export abstract class TaskSuggestions {
  abstract search(text: string, signal: AbortSignal): Promise<Task[]>;
}

export abstract class TaskReader {
  abstract page(filter: Search, position: number | string): Promise<TaskPage>;
  abstract month(query: CalendarQuery): Promise<Record<string, number>>;
  abstract stats(query: CounterQuery): Promise<Stats>;
}

export abstract class TaskWriter {
  abstract create(data: Draft, key: string): Promise<{ id: string }>;
  abstract edit(original: Task, data: Draft): Promise<void>;
  abstract prioritize(id: string, priority: Priority, version?: number): Promise<void>;
  abstract reschedule(id: string, dueDate: string | null, version: number): Promise<void>;
  abstract complete(id: string): Promise<void>;
  abstract trash(id: string): Promise<void>;
  abstract restore(id: string): Promise<void>;
}

export abstract class Subtasks {
  abstract details(id: string): Promise<Details>;
  abstract add(id: string, title: string): Promise<{ id: string }>;
  abstract check(id: string, item: Item): Promise<void>;
  abstract remove(id: string, item: string): Promise<void>;
}
