import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Details, Draft, Item, Plan, planOf, Stats, Task, Tasks } from '../application/tasks';

@Injectable()
export class HttpTasks extends Tasks {
  private http = inject(HttpClient);
  private request<T = void>(method: string, path: string, body?: unknown) {
    return firstValueFrom(this.http.request<T>(method, '/api/tasks' + path, { body }));
  }
  page(trash: boolean, page: number) {
    return this.request<Task[]>('GET', (trash ? '/trash' : '/search') + '?size=100&page=' + page);
  }
  details(id: string) {
    return this.request<Details>('GET', '/' + id + '/plan');
  }
  stats() {
    return this.request<Stats>('GET', '/stats');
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
