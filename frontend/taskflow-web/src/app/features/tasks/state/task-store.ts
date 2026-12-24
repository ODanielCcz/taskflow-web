import { computed, inject, Injectable, signal } from '@angular/core';
import { injectSessionCheck } from '@core/session';
import { message, Ui } from '@core/ui';
import { PermissionDenied } from '@core/permission-denied';
import { Draft, Item, Priority, Task } from '../domain/task';
import { Listing, TaskConflict, TaskWriter, Subtasks } from '../application/tasks';
import { ListChange, TaskList } from './task-list';
import { CreateTask } from '../application/create-task';
import { TaskSearch } from './task-search';
import { TaskSelection } from './task-selection';
import { UndoQueue } from './undo-queue';

@Injectable()
export class TaskStore {
  private readonly api = inject(TaskWriter);
  private readonly subtasks = inject(Subtasks);
  private readonly list = inject(TaskList);
  private readonly search = inject(TaskSearch);
  private readonly selection = inject(TaskSelection);
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private readonly changes = signal(0);
  private readonly unavailableTask = signal<{ id: string } | null>(null);
  private readonly saving = signal(false);
  private readonly lastMove = signal<{
    id: string;
    title: string;
    version: number;
    previous: string | null;
    destination: string;
  } | null>(null);
  private readonly creation = new CreateTask(this.api, () => crypto.randomUUID());

  readonly undo = inject(UndoQueue);
  readonly changed = this.changes.asReadonly();
  readonly unavailable = this.unavailableTask.asReadonly();
  readonly dateUndo = this.lastMove.asReadonly();
  readonly busy = this.saving.asReadonly();
  readonly rows = this.list.rows;
  readonly stats = this.list.stats;
  readonly calendar = this.list.calendar;
  readonly more = this.list.more;
  readonly appending = this.list.appending;
  readonly loading = this.list.loading;
  readonly error = this.list.error;
  readonly selected = this.selection.selected;
  readonly items = this.selection.items;
  readonly reading = this.selection.reading;
  readonly options = computed(() => [
    ...new Map([...this.search.results(), ...this.rows()].map((t) => [t.id, t])).values(),
  ]);
  readonly current = computed(
    () => this.rows().find((t) => t.id === this.selected()) ?? this.selection.preview(),
  );

  dismissDateUndo() {
    this.lastMove.set(null);
  }

  lookup(value: string) {
    if (this.active()) this.search.lookup(this.list.inTrash ? '' : value);
  }

  async load(listing?: Listing) {
    if (listing?.filter.trash) this.search.cancel();
    this.applyListChange(await this.list.load(listing));
  }

  async next() {
    this.applyListChange(await this.list.next());
  }

  private applyListChange(change: ListChange) {
    if (!this.active()) return;
    if (change === 'replaced') this.selection.reconcile(this.rows());
    if (change === 'revoked') {
      this.clearUnavailable(this.selected());
      this.dismissDateUndo();
    }
  }

  async select(id: string | null, preview?: Task) {
    if (!this.active()) return;
    if (!id) return this.selection.clear();
    try {
      await this.selection.open(id, preview);
    } catch (error) {
      if (!(error instanceof PermissionDenied)) throw error;
      if (!this.active() || this.selected() !== id) return;
      this.ui.toast(error.message);
      await this.forgetTask(id);
    }
  }

  private clearUnavailable(id?: string | null) {
    this.search.cancel();
    if (id) {
      this.unavailableTask.set({ id });
      this.undo.dismiss(id);
      if (this.dateUndo()?.id === id) this.dismissDateUndo();
      this.list.remove(id);
      if (this.selected() === id) this.selection.clear();
    }
    this.changes.update((n) => n + 1);
  }

  private async forgetTask(id?: string, revision = this.list.currentRevision) {
    this.clearUnavailable(id);
    if (revision === this.list.currentRevision) await this.load();
  }

  private async run(
    id: string | undefined,
    action: () => Promise<unknown>,
    feedback: string,
    refresh: () => Promise<void> = () => this.load(),
  ) {
    if (this.busy() || !this.active()) return false;
    this.saving.set(true);
    const revision = this.list.currentRevision;
    try {
      await action();
      if (!this.active()) return false;
      if (id && this.dateUndo()?.id === id) this.dismissDateUndo();
      this.changes.update((n) => n + 1);
      if (feedback) this.ui.toast(feedback);
      await refresh();
      return this.active();
    } catch (e) {
      if (!this.active()) return false;
      if (e instanceof PermissionDenied) {
        this.ui.toast(e.message);
        await this.forgetTask(id, revision);
      } else if (e instanceof TaskConflict) {
        if (id && this.dateUndo()?.id === id) this.dismissDateUndo();
        this.ui.toast(e.message || 'La tarea ha cambiado. Vuelve a abrirla para editarla.');
        await this.load();
      } else this.ui.toast(message(e));
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  newDraft() {
    this.creation.reset();
  }

  save(draft: Draft, original?: Task) {
    if (original?.editable === false) return Promise.resolve(false);
    return this.run(
      original?.id,
      () => (original ? this.api.edit(original, draft) : this.creation.execute(draft)),
      'Tarea guardada',
    );
  }

  async reschedule(task: Task, destination: string) {
    const version = task.version;
    if (!version || task.editable === false || task.dueDate === destination || !destination)
      return false;
    return this.run(
      task.id,
      () => this.api.reschedule(task.id, destination, version),
      '',
      () => {
        this.lastMove.set({
          id: task.id,
          title: task.title,
          version: version + 1,
          previous: task.dueDate,
          destination,
        });
        return this.load();
      },
    );
  }

  async undoDate() {
    const move = this.dateUndo();
    if (!move) return;
    await this.run(
      move.id,
      () => this.api.reschedule(move.id, move.previous, move.version),
      'Fecha restaurada',
    );
  }

  async move(task: Task, priority: Priority) {
    if (task.editable === false || task.priority === priority || this.busy() || !this.active())
      return;
    const rollback = this.list.previewPriority(task, priority);
    const saved = await this.run(
      task.id,
      () => this.api.prioritize(task.id, priority, task.version),
      'Prioridad actualizada',
    );
    if (!saved && this.active()) rollback();
  }

  async change(id: string, action: 'complete' | 'trash' | 'restore') {
    const task =
      this.rows().find((row) => row.id === id) ??
      (this.selected() === id ? this.current() : undefined);
    if (task?.editable === false) return;
    const feedback = {
      complete: task?.recurrence ? 'Tarea completada. Serie actualizada.' : 'Tarea completada',
      trash: task ? '' : 'En la papelera',
      restore: 'Tarea restaurada',
    };
    await this.run(
      id,
      () => this.api[action](id),
      feedback[action],
      () => {
        if (action === 'trash' && task) this.undo.add(task);
        if (action === 'restore') this.undo.dismiss(id);
        return this.load();
      },
    );
  }
  addSubtask(id: string, title: string) {
    return this.updateSubtasks(id, () => this.subtasks.add(id, title.trim()));
  }
  checkSubtask(id: string, item: Item) {
    return this.updateSubtasks(id, () => this.subtasks.check(id, item));
  }
  removeSubtask(id: string, itemId: string) {
    return this.updateSubtasks(id, () => this.subtasks.remove(id, itemId));
  }
  private updateSubtasks(id: string, action: () => Promise<unknown>) {
    return this.run(id, action, 'Subtareas actualizadas', async () => {
      if (this.selected() === id) await this.select(id);
    });
  }
}
