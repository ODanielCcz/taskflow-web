import { computed, inject, Injectable, signal, effect, DestroyRef } from '@angular/core';
import { UndoQueue } from './undo';
import { Draft, Item, planOf, Priority, Stats, Task, Tasks } from './tasks';
import { message, Ui } from '../../core/ui';

@Injectable()
export class Store {
  private api = inject(Tasks);
  private ui = inject(Ui);
  readonly undo = inject(UndoQueue);
  private revision = 0;
  private selection = 0;
  private trash = false;
  private destroyed = inject(DestroyRef);
  readonly otherRows = signal<Task[] | null>(null);
  constructor() {
    effect((cleanup) => {
      if (!this.ui.expanded() || this.loading() || this.error()) return;
      let cancelled = false;
      cleanup(() => {
        cancelled = true;
      });
      void this.fetchRows(!this.trash, () => cancelled || this.destroyed.destroyed)
        .then((rows) => {
          if (!cancelled && rows) this.otherRows.set(rows);
        })
        .catch(() => {
          if (!cancelled) this.otherRows.set(null);
        });
    });
  }
  private async fetchRows(trash: boolean, cancelled: () => boolean) {
    const tasks = new Map<string, Task>();
    for (let page = 0; ; page++) {
      const batch = await this.api.page(trash, page);
      if (cancelled()) return null;
      batch.forEach((t) => tasks.set(t.id, t));
      if (batch.length < 100) return [...tasks.values()];
    }
  }
  readonly rows = signal<Task[]>([]);
  readonly stats = signal<Stats | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly selected = signal<string | null>(null);
  readonly current = computed(() => this.rows().find((t) => t.id === this.selected()));
  readonly items = signal<Item[]>([]);
  readonly reading = signal(false);
  async load(trash = false) {
    const revision = ++this.revision;
    this.trash = trash;
    this.loading.set(true);
    this.error.set('');
    try {
      this.otherRows.set(null);
      const tasks = await this.fetchRows(
        trash,
        () => revision !== this.revision || this.destroyed.destroyed,
      );
      if (!tasks) return;
      const stats = await this.api.stats();
      if (revision !== this.revision) return;
      this.rows.set(tasks);
      this.stats.set(stats);
      if (!this.current()) this.select(null);
    } catch (e) {
      if (revision === this.revision) this.error.set(message(e));
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }
  async select(id: string | null) {
    const n = ++this.selection;
    this.selected.set(id);
    this.items.set([]);
    this.reading.set(!!id);
    if (!id) return;
    try {
      const data = await this.api.details(id);
      if (n === this.selection) this.items.set(data.subtasks);
    } catch (e) {
      if (n === this.selection) this.ui.toast(message(e));
    } finally {
      if (n === this.selection) this.reading.set(false);
    }
  }
  private async run(action: () => Promise<unknown>, feedback: string) {
    if (this.busy()) return false;
    this.busy.set(true);
    try {
      await action();
      if (feedback) this.ui.toast(feedback);
      return true;
    } catch (e) {
      this.ui.toast(message(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
  async save(draft: Draft, old?: Task) {
    let id = old?.id;
    let partial = false;
    const ok = await this.run(async () => {
      if (!old) {
        id = (await this.api.create(draft)).id;
        partial = true;
      } else {
        if (old.title !== draft.title) {
          await this.api.rename(old.id, draft.title);
          partial = true;
        }
        if (old.description !== draft.description) {
          await this.api.describe(old.id, draft.description);
          partial = true;
        }
      }
      if (id && (!old || JSON.stringify(planOf(old)) !== JSON.stringify(planOf(draft))))
        await this.api.plan(id, draft);
    }, 'Tarea guardada');
    if (ok || partial) await this.load(this.trash);
    if (partial && !ok)
      this.ui.toast('Cambios parciales. Revisa la tarea antes de volver a guardar.');
    return ok || partial;
  }
  async move(t: Task, priority: Priority) {
    if (t.priority === priority || this.busy()) return;
    const before = this.rows();
    this.rows.update((rows) => rows.map((x) => (x.id === t.id ? { ...x, priority } : x)));
    if (!(await this.run(() => this.api.plan(t.id, { ...t, priority }), 'Prioridad actualizada')))
      this.rows.set(before);
  }
  async change(id: string, action: 'complete' | 'trash' | 'restore') {
    const task = this.rows().find((row) => row.id === id);
    const feedback = {
      complete: 'Tarea completada',
      trash: task ? '' : 'En la papelera',
      restore: 'Tarea restaurada',
    };
    if (!(await this.run(() => this.api[action](id), feedback[action]))) return;
    if (action === 'trash' && task) this.undo.add(task);
    if (action === 'restore') this.undo.dismiss(id);
    await this.load(this.trash);
  }
  async subtask(id: string, action: 'add' | 'remove' | 'check', data: Item) {
    const ok = await this.run(
      () =>
        action === 'add'
          ? this.api.add(id, data.title)
          : action === 'check'
            ? this.api.check(id, data)
            : this.api.remove(id, data.id),
      'Subtareas actualizadas',
    );
    if (ok && this.selected() === id) await this.select(id);
    return ok;
  }
}
