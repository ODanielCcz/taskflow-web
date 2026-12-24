import { inject, signal } from '@angular/core';
import { injectSessionCheck } from '../session';
import { message, Ui } from '../ui';
import { PermissionDenied } from '../permission-denied';

function describe(error: unknown) {
  return error instanceof PermissionDenied ? error.message : message(error);
}

/** A query belongs to the active view, session and most recent selection. */
export class LatestQuery<T> {
  private readonly active = injectSessionCheck();
  private revision = 0;
  private readonly result = signal<T | null>(null);
  readonly data = this.result.asReadonly();
  private readonly pending = signal(false);
  private readonly failure = signal('');
  readonly loading = this.pending.asReadonly();
  readonly error = this.failure.asReadonly();

  async load(fetchData: () => Promise<T>, keepPrevious = false) {
    if (!this.active()) return;
    const revision = ++this.revision;
    if (!keepPrevious) this.result.set(null);
    this.pending.set(true);
    this.failure.set('');
    try {
      const result = await fetchData();
      if (this.active() && revision === this.revision) this.result.set(result);
    } catch (error) {
      if (this.active() && revision === this.revision) {
        if (error instanceof PermissionDenied) this.result.set(null);
        this.failure.set(describe(error));
      }
    } finally {
      if (revision === this.revision) this.pending.set(false);
    }
  }
}

export abstract class MutationState {
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private readonly pending = signal(false);
  private readonly failure = signal('');
  readonly busy = this.pending.asReadonly();
  readonly writeError = this.failure.asReadonly();

  clearWriteError() {
    this.failure.set('');
  }

  protected onAccessChange?(): Promise<unknown>;

  protected async save(
    write: () => Promise<unknown>,
    feedback: string,
    refresh: () => Promise<unknown>,
  ) {
    if (this.busy() || !this.active()) return false;
    this.pending.set(true);
    this.failure.set('');
    try {
      await write();
      if (!this.active()) return false;
      this.ui.toast(feedback);
      // Refreshing the view may fail independently of a confirmed write.
      await refresh();
      return this.active();
    } catch (error) {
      if (this.active()) {
        this.failure.set(describe(error));
        if (error instanceof PermissionDenied) await this.onAccessChange?.();
      }
      return false;
    } finally {
      this.pending.set(false);
    }
  }
}
