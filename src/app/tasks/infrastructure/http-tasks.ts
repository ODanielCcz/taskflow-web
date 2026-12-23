import { QueryCache } from '../../core/query-cache';
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  Search,
  TaskPage,
  Details,
  Draft,
  Item,
  Plan,
  planOf,
  Stats,
  Tasks,
} from '../application/tasks';

@Injectable()
export class HttpTasks extends Tasks {
  private http = inject(HttpClient);
  private cache = inject(QueryCache);
  private request<T = void>(method: string, path: string, body?: unknown) {
    const url = '/api/tasks' + path;
    const send = () => firstValueFrom(this.http.request<T>(method, url, { body }));
    if (method === 'GET') return this.cache.read(url, send);
    return send().then((response) => {
      this.cache.invalidate();
      return response;
    });
  }
  private params(filter: Search) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(filter)) if (value) params.set(name, String(value));
    params.sort();
    return params;
  }
  page(filter: Search, page: number) {
    return this.request<TaskPage>('GET', '/page?page=' + page + '&size=30&' + this.params(filter));
  }
  month(day: string, { q, priority }: Search) {
    return this.request<Record<string, number>>(
      'GET',
      '/month?day=' + day.slice(0, 8) + '01&' + this.params({ q, priority }),
    );
  }
  details(id: string) {
    return this.request<Details>('GET', '/' + id + '/plan');
  }
  stats(today: string) {
    return this.request<Stats>('GET', '/counters?day=' + today);
  }
  create({ title, description }: Draft) {
    return this.request<{ id: string }>('POST', '', { title, description });
  }
  plan(id: string, data: Plan) {
    return this.request('PUT', '/' + id + '/plan', planOf(data));
  }
  rename(id: string, title: string) {
    return this.request('PATCH', '/' + id + '/title', { title });
  }
  describe(id: string, description: string | null) {
    return this.request('PATCH', '/' + id + '/description', { description });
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
