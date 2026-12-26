import { computed, inject, Injectable, signal } from '@angular/core';
import { injectSessionCheck } from '@core/session';
import { PermissionDenied } from '@core/permission-denied';
import { message, Ui } from '@core/ui';
import { queryFreshnessMs } from '@core/query-freshness';
import {
  Listing,
  overviewFor,
  sameQuery,
  Stats,
  TaskCursorRejected,
  TaskPage,
  TaskReader,
} from '../application/tasks';
import { AccessSnapshot, reconcileTask, restrictTasks } from '../domain/assignment';
import { Task } from '../domain/task';

export type ListChange = 'replaced' | 'revoked' | undefined;
type LoadMode = 'reload' | 'filter' | 'background';
type Overview = ReturnType<typeof overviewFor> & { until: number };

function appendPage(rows: Map<string, Task>, items: Task[]) {
  for (const task of items) {
    const previous = rows.get(task.id);
    rows.set(task.id, previous ? reconcileTask(task, previous) : task);
  }
}

@Injectable()
export class TaskList {
  private readonly api = inject(TaskReader);
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private listing?: Listing;
  private visible?: Overview;
  private access?: AccessSnapshot;
  private revision = 0;
  private lastPage = 0;
  private refreshing?: Promise<ListChange>;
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
    this.lastPage = index;
    this.nextPage.set(batch.hasMore ? { index: index + 1, cursor: batch.nextCursor } : null);
  }

  private failed(error: unknown, appending = false): ListChange {
    this.visible = undefined;
    if (error instanceof PermissionDenied) {
      this.data.set([]);
      this.lastPage = 0;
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

  async load(listing = this.listing, mode: LoadMode = 'reload'): Promise<ListChange> {
    if (!listing || !this.active()) return;
    const background = mode === 'background';
    if (mode !== 'filter') this.visible = undefined;
    this.listing = listing;
    this.access = undefined;
    const revision = ++this.revision;
    this.pending.set(!background);
    this.fetchingNext.set(false);
    if (!background) {
      this.lastPage = 0;
      this.nextPage.set(null);
      this.failure.set('');
    }
    const snapshot = this.read(listing, revision, background);
    this.refreshing = background ? snapshot : undefined;
    try {
      return await snapshot;
    } finally {
      if (revision === this.revision) {
        this.pending.set(false);
        this.refreshing = undefined;
      }
    }
  }

  private async read(listing: Listing, revision: number, background: boolean): Promise<ListChange> {
    try {
      // Only keep the aggregates already on screen, never task rows or previous projects.
      const query = overviewFor(listing);
      const now = Date.now();
      const visible = this.visible && now < this.visible.until ? this.visible : undefined;
      const reuse = visible && sameQuery(visible.counters, query.counters);
      const sameMonth = query.month && reuse && sameQuery(visible.month, query.month);
      const [first, stats, calendar] = await Promise.all([
        listing.summaryOnly ? { items: [], hasMore: false } : this.api.page(listing.filter, 0),
        (reuse && this.counters()) || this.api.stats(query.counters),
        !query.month ? {} : sameMonth ? this.counts() : this.api.month(query.month),
      ]);
      if (!this.accepts(revision)) return;
      // Each cursor belongs to the new result. Publish only once all visible pages are ready.
      let batch: TaskPage = first;
      let index = 0;
      const rows = new Map(batch.items.map((task) => [task.id, task]));
      while (index < this.lastPage && batch.hasMore) {
        index++;
        try {
          batch = await this.api.page(listing.filter, batch.nextCursor || index);
        } catch (error) {
          if (!(error instanceof TaskCursorRejected) || !this.accepts(revision)) throw error;
          batch = await this.api.page(listing.filter, index);
        }
        if (!this.accepts(revision)) return;
        appendPage(rows, batch.items);
      }
      this.publish([...rows.values()]);
      this.advance(batch, index);
      this.counters.set(stats);
      this.counts.set(calendar);
      this.visible = this.access
        ? undefined
        : {
            ...query,
            until: reuse ? visible.until : now + queryFreshnessMs,
          };
      this.failure.set('');
      return 'replaced';
    } catch (error) {
      if (!this.accepts(revision) || (background && !(error instanceof PermissionDenied))) return;
      return this.failed(error);
    }
  }

  async next(): Promise<ListChange> {
    let next = this.nextPage();
    if (!this.listing || !next || this.appending() || this.loading() || !this.active()) return;
    const revision = this.revision;
    this.fetchingNext.set(true);
    try {
      // Preserve the activation while a live update replaces the visible pages and their cursor.
      if (this.refreshing) {
        await this.refreshing;
        const current = this.nextPage();
        if (!this.accepts(revision) || !current) return;
        next = current;
      }
      const batch = await this.api.page(this.listing.filter, next.cursor || next.index);
      if (!this.accepts(revision)) return;
      const merged = new Map(this.rows().map((task) => [task.id, task]));
      appendPage(merged, batch.items);
      this.publish([...merged.values()]);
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
    this.visible = undefined;
    this.data.update((rows) => rows.filter((row) => row.id !== id));
  }

  private publish(rows: Task[]) {
    this.data.set(this.access ? restrictTasks(rows, this.access) : rows);
  }

  applyDetail(detail: Task) {
    const rows = this.rows();
    const row = rows.find((item) => item.id === detail.id);
    if (!row) return;
    const latest = reconcileTask(row, detail);
    if (latest !== row) this.publish(rows.map((item) => (item === row ? latest : item)));
  }

  enforceAccess(access: AccessSnapshot) {
    this.visible = undefined;
    this.access = access;
    const scope = this.listing?.filter.projectId;
    if (scope && !access.has(scope)) {
      this.revision++;
      this.refreshing = undefined;
      this.pending.set(false);
      this.fetchingNext.set(false);
      const reason = 'El proyecto ya no está disponible.';
      if (this.error() !== reason) this.failed(new PermissionDenied(reason));
      return;
    }
    this.publish(this.rows());
  }

  // Roll back only the same object, never a row replaced by a later refresh.
  previewPriority(task: Task, priority: Task['priority']) {
    const optimistic = { ...task, priority };
    this.data.update((rows) => rows.map((row) => (row.id === task.id ? optimistic : row)));
    return () => this.data.update((rows) => rows.map((row) => (row === optimistic ? task : row)));
  }
}
