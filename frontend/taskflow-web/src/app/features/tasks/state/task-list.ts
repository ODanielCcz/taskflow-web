import { computed, inject, Injectable, signal } from '@angular/core';
import { injectSessionCheck } from '@core/session';
import { PermissionDenied } from '@core/permission-denied';
import { message, Ui } from '@core/ui';
import { Listing, Stats, TaskCursorRejected, TaskPage, TaskReader } from '../application/tasks';
import { Task } from '../domain/task';

export type ListChange = 'replaced' | 'revoked' | undefined;

@Injectable()
export class TaskList {
  private readonly api = inject(TaskReader);
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private listing?: Listing;
  private revision = 0;
  private readonly nextPage = signal<{ index: number; cursor?: string | null } | null>(null);
  private readonly fetchingNext = signal(false);
  private readonly counts = signal<Record<string, number>>({});
  private readonly data = signal<Task[]>([]);
  private readonly counters = signal<Stats | null>(null);
  private readonly pending = signal(false);
  private readonly failure = signal('');

  readonly rows = this.data.asReadonly();
  readonly stats = this.counters.asReadonly();
  readonly calendar = this.counts.asReadonly();
  readonly more = computed(() => this.nextPage() !== null);
  readonly appending = this.fetchingNext.asReadonly();
  readonly loading = this.pending.asReadonly();
  readonly error = this.failure.asReadonly();

  get currentRevision() {
    return this.revision;
  }
  get inTrash() {
    return !!this.listing?.filter.trash;
  }

  private accepts(revision: number) {
    return this.revision === revision && this.active();
  }

  private advance(batch: TaskPage, index: number) {
    this.nextPage.set(batch.hasMore ? { index: index + 1, cursor: batch.nextCursor } : null);
  }

  private failed(error: unknown, appending = false): ListChange {
    if (error instanceof PermissionDenied) {
      this.data.set([]);
      this.nextPage.set(null);
      this.counts.set({});
      this.counters.set(null);
      this.failure.set(error.message);
      return 'revoked';
    }
    if (appending) this.ui.toast(message(error));
    else this.failure.set(message(error));
    return undefined;
  }

  async load(listing = this.listing): Promise<ListChange> {
    if (!listing || !this.active()) return;
    this.listing = listing;
    const revision = ++this.revision;
    this.pending.set(true);
    this.fetchingNext.set(false);
    this.nextPage.set(null);
    this.failure.set('');
    try {
      const [batch, stats, calendar] = await Promise.all([
        listing.summaryOnly ? { items: [], hasMore: false } : this.api.page(listing.filter, 0),
        this.api.stats(listing.today, listing.filter),
        listing.calendar ? this.api.month(listing.calendar, listing.filter) : {},
      ]);
      if (!this.accepts(revision)) return;
      this.data.set(batch.items);
      this.advance(batch, 0);
      this.counters.set(stats);
      this.counts.set(calendar);
      return 'replaced';
    } catch (error) {
      return this.accepts(revision) ? this.failed(error) : undefined;
    } finally {
      if (revision === this.revision) this.pending.set(false);
    }
  }

  async next(): Promise<ListChange> {
    const next = this.nextPage();
    if (!this.listing || !next || this.appending() || this.loading() || !this.active()) return;
    const revision = this.revision;
    this.fetchingNext.set(true);
    try {
      const batch = await this.api.page(this.listing.filter, next.cursor || next.index);
      if (!this.accepts(revision)) return;
      const merged = new Map([...this.rows(), ...batch.items].map((task) => [task.id, task]));
      this.data.set([...merged.values()]);
      this.advance(batch, next.index);
      return undefined;
    } catch (error) {
      if (!this.accepts(revision)) return;
      if (error instanceof TaskCursorRejected) {
        this.nextPage.set({ index: next.index });
        this.ui.toast('No se pudo continuar. Vuelve a pulsar «Mostrar más».');
        return;
      }
      return this.failed(error, true);
    } finally {
      if (revision === this.revision) this.fetchingNext.set(false);
    }
  }

  remove(id: string) {
    this.data.update((rows) => rows.filter((row) => row.id !== id));
  }

  // Roll back only the same object, never a row replaced by a later refresh.
  previewPriority(task: Task, priority: Task['priority']) {
    const optimistic = { ...task, priority };
    this.data.update((rows) => rows.map((row) => (row.id === task.id ? optimistic : row)));
    return () => this.data.update((rows) => rows.map((row) => (row === optimistic ? task : row)));
  }
}
