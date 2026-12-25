import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { QueryCache } from './query-cache';
import { Session } from './session';
import { type LiveEvent, openChannel } from './live-channel';

export type { LiveEvent } from './live-channel';
type Listener = (event: LiveEvent) => void;
function combine(previous: LiveEvent | null, next: LiveEvent): LiveEvent {
  return previous && previous !== next ? 'sync' : next;
}

/** One channel per signed-in tab. Each route owns its pending work. */
@Injectable({ providedIn: 'root' })
export class LiveUpdates {
  private readonly session = inject(Session);
  private readonly cache = inject(QueryCache);
  private readonly views = new Set<Listener>();
  private readonly watching = signal(false);
  private readonly lagging = signal(false);
  readonly delayed = this.lagging.asReadonly();
  private enqueue?: Listener;

  constructor() {
    const key = computed(() => this.watching() && this.session.profile() && this.session.owner);
    effect((cleanup) => {
      const owner = key();
      if (!owner || !this.session.token) return;
      let batch: LiveEvent | null = null;
      let timer: ReturnType<typeof setTimeout> | undefined;
      this.enqueue = (next) => {
        batch = combine(batch, next);
        // A fixed window bounds latency even when changes arrive continuously.
        timer ??= setTimeout(() => {
          timer = undefined;
          if (!batch || owner !== this.session.owner) return;
          this.cache.invalidate();
          for (const notify of this.views) notify(batch);
          batch = null;
        }, 90);
      };
      const disconnect = openChannel(this.session, owner, this.enqueue, (value) =>
        this.lagging.set(value),
      );
      cleanup(() => {
        this.enqueue = undefined;
        clearTimeout(timer);
        disconnect();
      });
    });
  }

  refresh() {
    this.enqueue?.('sync');
  }

  watch(listener: Listener, busy?: () => boolean) {
    const owner = this.session.owner;
    const pending = signal<LiveEvent | null>(null);
    const notify: Listener = (event) => pending.update((old) => combine(old, event));
    this.views.add(notify);
    this.watching.set(true);
    inject(DestroyRef).onDestroy(() => {
      this.views.delete(notify);
      if (!this.views.size) this.watching.set(false);
    });
    effect(() => {
      const event = pending();
      if (!event || busy?.()) return;
      pending.set(null);
      if (owner && owner === this.session.owner) untracked(() => listener(event));
    });
  }
}
