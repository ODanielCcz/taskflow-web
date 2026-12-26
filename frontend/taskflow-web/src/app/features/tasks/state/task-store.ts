import { computed, inject, Injectable, signal } from '@angular/core';
import { injectSessionCheck } from '@core/session';
import { message, Ui } from '@core/ui';
import { PermissionDenied } from '@core/permission-denied';
import type { Project } from '@features/projects/domain/project';
import { canEdit, reconcileTask } from '../domain/assignment';
import { Draft, Item, Priority, Task } from '../domain/task';
import { Listing, TaskConflict, TaskWriter, Subtasks } from '../application/tasks';
import { ListChange, TaskList } from './task-list';
import { CreateTask } from '../application/create-task';
import { TaskSearch } from './task-search';
import { TaskSelection } from './task-selection';
import { UndoQueue } from './undo-queue';

interface WriteOptions {
  refresh?: () => Promise<void>;
  reportError?: (text: string) => void;
}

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
    projectId?: string | null;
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
  readonly current = computed(() => {
    const detail = this.selection.preview();
    const row = this.rows().find((task) => task.id === this.selected());
    return row && detail ? reconcileTask(row, detail) : (row ?? detail);
  });

  dismissDateUndo() {
    this.lastMove.set(null);
  }

  lookup(value: string) {
    if (this.active()) this.search.lookup(this.list.inTrash ? '' : value);
  }

  async load(listing?: Listing, mode: 'reload' | 'filter' = 'reload') {
    if (listing?.filter.trash) this.search.cancel();
    const previous = this.selection.preview();
    const change = await this.list.load(listing, mode);
    const detail = this.selection.preview();
    // A panel opened during this request may already have a newer version or fewer rights.
    if (change === 'replaced' && detail && detail !== previous) this.list.applyDetail(detail);
    this.applyListChange(change);
  }

  async next() {
    this.applyListChange(await this.list.next());
  }

  async refresh(editor?: Task) {
    if (!this.active() || this.busy()) return;
    this.search.refresh();
    const previous = this.unavailable();
    const selected = this.selected() ?? editor?.id;
    const details = selected ? this.select(selected, this.current() ?? editor, true) : undefined;
    const change = await this.list.load(undefined, 'background');
    if (change === 'revoked') this.applyListChange(change, true);
    // A denial from the detail request takes precedence over a slower list snapshot.
    const denied = this.unavailable();
    if (change === 'replaced' && denied && denied !== previous) this.list.remove(denied.id);
    await details;
    const detail = this.selection.preview();
    if (change === 'replaced' && detail && detail.id === selected && this.active()) {
      this.list.applyDetail(detail);
    }
  }

  enforceAccess(projects: readonly Project[]) {
    if (!this.active()) return;
    const access = new Map(projects.map((project) => [project.id, project.capabilities]));
    const canWrite = (id?: string | null) => !id || access.get(id)?.editTasks === true;
    const selected = this.current();
    if (selected?.projectId && !access.has(selected.projectId))
      this.clearUnavailable(selected.id, true);
    this.selection.enforceAccess(access);
    this.search.enforceAccess(access);
    this.list.enforceAccess(access);
    if (!canWrite(this.dateUndo()?.projectId)) this.dismissDateUndo();
    for (const item of this.undo.pending()) {
      if (!canWrite(item.projectId)) this.undo.dismiss(item.id);
    }
  }

  private applyListChange(change: ListChange, background = false) {
    if (!this.active()) return;
    if (change === 'replaced') this.selection.reconcile(this.rows());
    if (change === 'revoked') {
      this.clearUnavailable(this.selected(), background);
      this.dismissDateUndo();
    }
  }

  async select(id: string | null, preview?: Task, background = false) {
    if (!this.active()) return;
    if (!id) return this.selection.clear();
    try {
      const detail = await this.selection.open(id, preview, background);
      if (detail) this.list.applyDetail(detail);
    } catch (error) {
      if (!(error instanceof PermissionDenied)) throw error;
      if (!this.active() || this.selected() !== id) return;
      if (background) this.clearUnavailable(id, true);
      else {
        this.ui.toast(error.message);
        await this.forgetTask(id);
      }
    }
  }

  private clearUnavailable(id?: string | null, background = false) {
    this.search.cancel();
    if (id) {
      this.unavailableTask.set({ id });
      this.undo.dismiss(id);
      if (this.dateUndo()?.id === id) this.dismissDateUndo();
      this.list.remove(id);
      if (this.selected() === id) this.selection.clear();
    }
    if (!background) this.changes.update((n) => n + 1);
  }

  private async forgetTask(id?: string, revision = this.list.currentRevision) {
    this.clearUnavailable(id);
    if (revision === this.list.currentRevision) await this.load();
  }

  private async run(
    id: string | undefined,
    action: () => Promise<unknown>,
    feedback: string,
    options: WriteOptions = {},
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
      await (options.refresh?.() ?? this.load());
      return this.active();
    } catch (e) {
      if (!this.active()) return false;
      const report = options.reportError ?? ((text: string) => this.ui.toast(text));
      if (e instanceof PermissionDenied) {
        this.ui.toast(e.message);
        await this.forgetTask(id, revision);
      } else if (e instanceof TaskConflict) {
        if (id && this.dateUndo()?.id === id) this.dismissDateUndo();
        report(e.message || 'La tarea ha cambiado. Vuelve a abrirla para editarla.');
        await this.load();
      } else report(message(e));
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  newDraft() {
    this.creation.reset();
  }

  private knownTask(id: string) {
    return this.selected() === id ? this.current() : this.rows().find((row) => row.id === id);
  }

  private writable(task: Task) {
    const latest = this.knownTask(task.id);
    if (!latest && this.unavailable()?.id === task.id) return false;
    return canEdit(task) && (!latest || canEdit(latest));
  }

  save(draft: Draft, original?: Task, reportError?: (text: string) => void) {
    if (original && !this.writable(original)) return Promise.resolve(false);
    return this.run(
      original?.id,
      () => (original ? this.api.edit(original, draft) : this.creation.execute(draft)),
      'Tarea guardada',
      { reportError },
    );
  }

  async reschedule(task: Task, destination: string) {
    const version = task.version;
    if (!version || !this.writable(task) || task.dueDate === destination || !destination)
      return false;
    return this.run(task.id, () => this.api.reschedule(task.id, destination, version), '', {
      refresh: () => {
        this.lastMove.set({
          id: task.id,
          title: task.title,
          projectId: task.projectId,
          version: version + 1,
          previous: task.dueDate,
          destination,
        });
        return this.load();
      },
    });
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
    if (!this.writable(task) || task.priority === priority || this.busy() || !this.active()) return;
    const rollback = this.list.previewPriority(task, priority);
    const saved = await this.run(
      task.id,
      () => this.api.prioritize(task.id, priority, task.version),
      'Prioridad actualizada',
    );
    if (!saved && this.active()) rollback();
  }

  async change(id: string, action: 'complete' | 'trash' | 'restore') {
    const task = this.knownTask(id);
    if (task ? !canEdit(task) : this.unavailable()?.id === id) return;
    const feedback = {
      complete: task?.recurrence ? 'Tarea completada. Serie actualizada.' : 'Tarea completada',
      trash: task ? '' : 'En la papelera',
      restore: 'Tarea restaurada',
    };
    await this.run(id, () => this.api[action](id), feedback[action], {
      refresh: () => {
        if (action === 'trash' && task) this.undo.add(task);
        if (action === 'restore') this.undo.dismiss(id);
        return this.load();
      },
    });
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
    const task = this.knownTask(id);
    if (task && !canEdit(task)) return Promise.resolve(false);
    return this.run(id, action, 'Subtareas actualizadas', {
      refresh: async () => {
        if (this.selected() === id) await this.select(id);
      },
    });
  }
}
