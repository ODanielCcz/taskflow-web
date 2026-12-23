import { computed, inject, Injectable, signal, DestroyRef } from '@angular/core';
import { UndoQueue } from './undo';
import { Draft, Listing, Item, planOf, Priority, Stats, Task, Tasks } from './tasks';
import { message, Ui } from '../../core/ui';

@Injectable()
export class Store {
  private api = inject(Tasks);
  private ui = inject(Ui);
  readonly undo = inject(UndoQueue);
  private revision = 0;
  private selection = 0;
  private destroyed = inject(DestroyRef);
  private listing!: Listing;
  private index = 0;
  readonly more = signal(false);
  readonly appending = signal(false);
  readonly calendar = signal<Record<string, number>>({});
  readonly rows = signal<Task[]>([]);
  readonly stats = signal<Stats | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly selected = signal<string | null>(null);
  private preview = signal<Task | undefined>(undefined);
  private suggestions = signal<Task[]>([]);
  private lookupRevision = 0;
  private timer?: ReturnType<typeof setTimeout>;
  readonly options = computed(() => [
    ...new Map([...this.suggestions(), ...this.rows()].map((t) => [t.id, t])).values(),
  ]);
  readonly current = computed(
    () => this.rows().find((t) => t.id === this.selected()) ?? this.preview(),
  );
  lookup(value: string) {
    clearTimeout(this.timer);
    const revision = ++this.lookupRevision;
    this.suggestions.set([]);
    const q = value.trim().slice(0, 250);
    if (!q || this.listing?.filter.trash) return;
    this.timer = setTimeout(async () => {
      if (this.destroyed.destroyed) return;
      try {
        const result = await this.api.page({ q }, 0);
        if (revision === this.lookupRevision && !this.destroyed.destroyed)
          this.suggestions.set(result.items);
      } catch (e) {
        if (revision === this.lookupRevision && !this.destroyed.destroyed)
          this.ui.toast(message(e));
      }
    }, 250);
  }
  readonly items = signal<Item[]>([]);
  readonly reading = signal(false);
  async load(listing: Listing = this.listing) {
    if (this.destroyed.destroyed) return;
    this.listing = listing;
    const revision = ++this.revision;
    this.loading.set(true);
    this.appending.set(false);
    this.more.set(false);
    this.error.set('');
    try {
      const [batch, stats, calendar] = await Promise.all([
        listing.summaryOnly ? { items: [], hasMore: false } : this.api.page(listing.filter, 0),
        this.api.stats(listing.today),
        listing.calendar ? this.api.month(listing.calendar, listing.filter) : {},
      ]);
      if (revision !== this.revision || this.destroyed.destroyed) return;
      this.preview.set(undefined);
      this.rows.set(batch.items);
      this.more.set(batch.hasMore);
      this.index = 0;
      this.stats.set(stats);
      this.calendar.set(calendar);
      if (!this.current()) void this.select(null);
    } catch (e) {
      if (revision === this.revision) this.error.set(message(e));
    } finally {
      if (revision === this.revision) this.loading.set(false);
    }
  }
  async next() {
    if (!this.more() || this.appending() || this.loading()) return;
    const revision = this.revision;
    this.appending.set(true);
    try {
      const batch = await this.api.page(this.listing.filter, this.index + 1);
      if (revision !== this.revision || this.destroyed.destroyed) return;
      const merged = new Map([...this.rows(), ...batch.items].map((t) => [t.id, t]));
      this.rows.set([...merged.values()]);
      this.index++;
      this.more.set(batch.hasMore);
    } catch (e) {
      if (revision === this.revision) this.ui.toast(message(e));
    } finally {
      if (revision === this.revision) this.appending.set(false);
    }
  }
  async select(id: string | null, preview?: Task) {
    if (id !== this.selected() || !id || preview) this.preview.set(preview);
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
    if (ok || partial) await this.load();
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
    else await this.load();
  }
  async change(id: string, action: 'complete' | 'trash' | 'restore') {
    const task =
      this.rows().find((row) => row.id === id) ??
      (this.selected() === id ? this.current() : undefined);
    const feedback = {
      complete: 'Tarea completada',
      trash: task ? '' : 'En la papelera',
      restore: 'Tarea restaurada',
    };
    if (!(await this.run(() => this.api[action](id), feedback[action]))) return;
    if (action === 'trash' && task) this.undo.add(task);
    if (action === 'restore') this.undo.dismiss(id);
    await this.load();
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
