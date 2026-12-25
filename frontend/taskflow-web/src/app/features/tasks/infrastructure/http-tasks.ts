import { rethrowAccess } from '@core/http/access-error';
import { QueryCache } from '@core/query-cache';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, fromEvent, takeUntil } from 'rxjs';
import {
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
  private http = inject(HttpClient);
  private cache = inject(QueryCache);
  private read<T>(path: string, reusable: (value: T) => boolean) {
    const url = '/api/tasks' + path;
    return this.cache.read(
      url,
      () => firstValueFrom(this.http.get<T>(url)).catch(rethrowAccess),
      reusable,
    );
  }

  private request<T = void>(method: string, path: string, body?: unknown, key?: string) {
    const url = '/api/tasks' + path;
    const headers = key ? { 'Idempotency-Key': key } : undefined;
    return firstValueFrom(this.http.request<T>(method, url, { body, headers }))
      .catch((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 409) {
          throw new TaskConflict(error.error?.detail, { cause: error });
        }
        rethrowAccess(error);
      })
      .finally(() => this.cache.invalidate());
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

  // Suggestions can be cancelled independently of cached list reads.
  async search(text: string, signal: AbortSignal) {
    if (signal.aborted) return [];
    const request = this.http.get<TaskPage>('/api/tasks' + this.pagePath({ q: text }, 0));
    const result = await firstValueFrom(request.pipe(takeUntil(fromEvent(signal, 'abort'))), {
      defaultValue: null,
    }).catch(rethrowAccess);
    return result?.items ?? [];
  }

  page(filter: Search, position: number | string) {
    return this.read<TaskPage>(
      this.pagePath(filter, position),
      (batch) => !filter.projectId && batch.items.every((task) => !task.projectId),
    ).catch((error: unknown) => {
      if (
        typeof position === 'string' &&
        error instanceof HttpErrorResponse &&
        error.status === 400
      )
        throw new TaskCursorRejected(undefined, { cause: error });
      throw error;
    });
  }
  month(day: string, { q, priority, projectId, unassigned, tag }: Search) {
    return this.read<Record<string, number>>(
      '/month?day=' +
        day.slice(0, 8) +
        '01&' +
        this.params({ q, priority, projectId, unassigned, tag }),
      () => !!unassigned,
    );
  }
  details(id: string) {
    return this.read<Details>('/' + id + '/plan', (detail) => !detail.plan?.projectId);
  }
  stats(today: string, { projectId, unassigned, tag }: Search) {
    const params = this.params({ projectId, unassigned, tag });
    return this.read<Stats>(
      '/counters?day=' + today + (params.size ? '&' + params : ''),
      () => !!unassigned,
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
