import { inject, Injectable, signal } from '@angular/core';
import { injectSessionCheck } from '@core/session';
import { message, Ui } from '@core/ui';
import { PermissionDenied } from '@core/permission-denied';
import { readOnly } from '../domain/assignment';
import { Item, Task } from '../domain/task';
import { Subtasks } from '../application/tasks';

@Injectable()
export class TaskSelection {
  private readonly api = inject(Subtasks);
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private revision = 0;
  private readonly id = signal<string | null>(null);
  private readonly suggestion = signal<Task | undefined>(undefined);
  private readonly subtasks = signal<Item[]>([]);
  private readonly pending = signal(false);

  readonly selected = this.id.asReadonly();
  readonly preview = this.suggestion.asReadonly();
  readonly items = this.subtasks.asReadonly();
  readonly reading = this.pending.asReadonly();

  reconcile(rows: Task[]) {
    this.suggestion.set(undefined);
    if (this.id() && !rows.some((row) => row.id === this.id())) this.clear();
  }

  clear() {
    this.revision++;
    this.pending.set(false);
    this.id.set(null);
    this.suggestion.set(undefined);
    this.subtasks.set([]);
  }

  readOnly() {
    this.suggestion.update((task) => (task ? readOnly(task) : task));
  }

  async open(id: string, preview?: Task, background = false) {
    if (!this.active()) return;
    if (id !== this.id() || preview) this.suggestion.set(preview);
    const current = ++this.revision;
    this.id.set(id);
    if (!background) this.subtasks.set([]);
    this.pending.set(!background);
    try {
      const data = await this.api.details(id);
      if (current !== this.revision || !this.active()) return;
      if (data.task?.id === id) this.suggestion.set(data.task);
      this.subtasks.set(data.subtasks);
    } catch (error) {
      if (current !== this.revision || !this.active()) return;
      if (error instanceof PermissionDenied) throw error;
      if (!background) this.ui.toast(message(error));
    } finally {
      if (current === this.revision) this.pending.set(false);
    }
  }
}
