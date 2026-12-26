import { inject, Injectable, signal } from '@angular/core';
import { injectSessionCheck } from '@core/session';
import { message, Ui } from '@core/ui';
import { PermissionDenied } from '@core/permission-denied';
import { AccessSnapshot, restrictTask } from '../domain/assignment';
import { Item, Task } from '../domain/task';
import { Subtasks } from '../application/tasks';

@Injectable()
export class TaskSelection {
  private readonly api = inject(Subtasks);
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private revision = 0;
  private access?: AccessSnapshot;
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

  enforceAccess(access: AccessSnapshot) {
    this.access = access;
    this.suggestion.update((task) => task && restrictTask(task, access));
  }

  private permitted(task: Task) {
    const current = this.access ? restrictTask(task, this.access) : task;
    if (!current) throw new PermissionDenied('El proyecto ya no está disponible.');
    return current;
  }

  async open(id: string, preview?: Task, background = false): Promise<Task | undefined> {
    if (!this.active()) return;
    this.access = undefined;
    if (id !== this.id() || preview) this.suggestion.set(preview);
    const current = ++this.revision;
    this.id.set(id);
    if (!background) this.subtasks.set([]);
    this.pending.set(!background);
    try {
      const data = await this.api.details(id);
      if (current !== this.revision || !this.active()) return;
      const detail = data.task?.id === id ? this.permitted(data.task) : undefined;
      if (detail) this.suggestion.set(detail);
      this.subtasks.set(data.subtasks);
      return detail;
    } catch (error) {
      if (current !== this.revision || !this.active()) return;
      if (error instanceof PermissionDenied) throw error;
      if (!background) this.ui.toast(message(error));
    } finally {
      if (current === this.revision) this.pending.set(false);
    }
    return undefined;
  }
}
