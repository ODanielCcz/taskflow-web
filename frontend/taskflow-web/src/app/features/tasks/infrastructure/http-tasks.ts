import { hasHttpStatus } from '@core/http/access-error';
import { ApiClient, WriteMethod } from '@core/http/api-client';
import { inject, Injectable } from '@angular/core';
import {
  CalendarQuery,
  CounterQuery,
  Search,
  TaskPage,
  Details,
  Stats,
  TaskReader,
  TaskWriter,
  Subtasks,
  TaskSuggestions,
  TaskConflict,
  TaskCursorRejected,
} from '../application/tasks';
import { Draft, Item, Priority, Task } from '../domain/task';

function payload({
  title,
  description,
  priority,
  dueDate,
  category,
  tags,
  projectId,
  recurrence,
}: Draft) {
  return { title, description, plan: { priority, dueDate, category, tags, projectId, recurrence } };
}

@Injectable()
export class HttpTasks implements TaskReader, TaskWriter, Subtasks, TaskSuggestions {
  private readonly api = inject(ApiClient);

  private read<T>(path: string, reusable: (value: T) => boolean) {
    return this.api.cached<T>('tasks' + path, reusable);
  }

  private async request<T = void>(method: WriteMethod, path: string, body?: unknown, key?: string) {
    const headers = key ? { 'Idempotency-Key': key } : undefined;
    try {
      return await this.api.request<T>(method, 'tasks' + path, body, { headers });
    } catch (error) {
      if (hasHttpStatus(error, 409)) throw new TaskConflict(error.error?.detail, { cause: error });
      throw error;
    }
  }
  private params(filter: Search) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filter)) if (value) params.set(name, String(value));
    params.sort();
    return params;
  }
  private pagePath(filter: Search, position: number | string) {
    const start =
      typeof position === 'string' ? 'cursor=' + encodeURIComponent(position) : 'page=' + position;
    return '/page?' + start + '&size=30&' + this.params(filter);
  }

  async search(text: string, signal: AbortSignal) {
    const path = 'tasks' + this.pagePath({ q: text }, 0);
    const result = await this.api.cancellable<TaskPage>(path, signal);
    return result?.items ?? [];
  }

  page(filter: Search, position: number | string) {
    return this.read<TaskPage>(
      this.pagePath(filter, position),
      (batch) => !filter.projectId && batch.items.every((task) => !task.projectId),
    ).catch((error: unknown) => {
      if (typeof position === 'string' && hasHttpStatus(error, 400))
        throw new TaskCursorRejected(undefined, { cause: error });
      throw error;
    });
  }
  month({ day, ...scope }: CalendarQuery) {
    return this.read<Record<string, number>>(
      '/month?day=' + day + '&' + this.params(scope),
      () => false,
    );
  }
  details(id: string) {
    return this.read<Details>('/' + id + '/plan', (detail) => !detail.plan?.projectId);
  }
  stats({ day, ...scope }: CounterQuery) {
    const params = this.params(scope);
    return this.read<Stats>(
      '/counters?day=' + day + (params.size ? '&' + params : ''),
      () => false,
    );
  }
  create(data: Draft, key: string) {
    return this.request<{ id: string }>('POST', '', payload(data), key);
  }
  edit(original: Task, data: Draft) {
    return this.request('PUT', '/' + original.id, {
      ...payload(data),
      expected: payload(original),
      expectedVersion: original.version,
    });
  }
  prioritize(id: string, priority: Priority, expectedVersion?: number) {
    return this.request('PATCH', '/' + id + '/priority', { priority, expectedVersion });
  }
  reschedule(id: string, dueDate: string | null, expectedVersion: number) {
    return this.request('PATCH', '/' + id + '/due-date', { dueDate, expectedVersion });
  }
  complete(id: string) {
    return this.request('PATCH', '/' + id + '/complete');
  }
  trash(id: string) {
    return this.request('DELETE', '/' + id);
  }
  restore(id: string) {
    return this.request('POST', '/' + id + '/restore');
  }
  add(id: string, title: string) {
    return this.request<{ id: string }>('POST', '/' + id + '/subtasks', { title });
  }
  check(id: string, item: Item) {
    return this.request('PATCH', '/' + id + '/subtasks/' + item.id, { done: !item.done });
  }
  remove(id: string, item: string) {
    return this.request('DELETE', '/' + id + '/subtasks/' + item);
  }
}
