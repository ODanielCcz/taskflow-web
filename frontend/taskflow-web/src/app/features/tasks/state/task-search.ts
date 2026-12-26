import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { injectSessionCheck } from '@core/session';
import { message, Ui } from '@core/ui';
import { AccessSnapshot, restrictTasks } from '../domain/assignment';
import { Task } from '../domain/task';
import { TaskSuggestions } from '../application/tasks';

@Injectable()
export class TaskSearch {
  private readonly api = inject(TaskSuggestions);
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private readonly matches = signal<Task[]>([]);
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: AbortController;
  private query = '';
  private access?: AccessSnapshot;

  readonly results = this.matches.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }

  lookup(value: string) {
    this.cancel();
    const text = value.trim().slice(0, 250);
    this.query = text;
    if (text && this.active()) this.timer = setTimeout(() => this.search(text), 250);
  }

  refresh() {
    if (this.query) this.lookup(this.query);
  }

  enforceAccess(access: AccessSnapshot) {
    // Restrict even a response already in flight when membership changed.
    this.access = access;
    this.matches.update((rows) => restrictTasks(rows, access));
  }

  cancel() {
    this.access = undefined;
    this.query = '';
    clearTimeout(this.timer);
    this.pending?.abort();
    this.pending = undefined;
    this.matches.set([]);
  }

  private async search(text: string) {
    if (!this.active()) return;
    const request = new AbortController();
    this.pending = request;
    try {
      const items = await this.api.search(text, request.signal);
      if (!request.signal.aborted && this.active()) {
        this.matches.set(this.access ? restrictTasks(items, this.access) : items);
      }
    } catch (error) {
      if (!request.signal.aborted && this.active()) this.ui.toast(message(error));
    } finally {
      if (request === this.pending) this.pending = undefined;
    }
  }
}
