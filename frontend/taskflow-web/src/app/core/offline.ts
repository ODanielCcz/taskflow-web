import { HttpClient } from '@angular/common/http';
import { DestroyRef, DOCUMENT, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  belongsTo,
  discard,
  draftPrefix,
  enqueue,
  listDrafts,
  OfflineItem,
  sessionKey,
} from '../../pwa/drafts.js';
import { QueryCache } from './query-cache';
import { Session } from './session';

@Injectable({ providedIn: 'root' })
export class OfflineDrafts {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly cache = inject(QueryCache);
  private readonly scope = inject(DestroyRef);
  private readonly synced = signal(0);
  private readonly items = signal<OfflineItem[]>([]);
  private running?: string;
  readonly revision = this.synced.asReadonly();
  readonly pending = this.items.asReadonly();
  private readonly connected = signal(navigator.onLine);
  readonly online = this.connected.asReadonly();
  private readonly sending = signal(false);
  readonly syncing = this.sending.asReadonly();
  private readonly failure = signal('');
  readonly error = this.failure.asReadonly();
  readonly profile = this.session.profile;

  constructor() {
    const document = inject(DOCUMENT);
    const offline = () => this.connected.set(false);
    const online = () => {
      this.connected.set(true);
      void this.sync();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === null || event.key === sessionKey || event.key.startsWith(draftPrefix)) {
        this.refresh();
        if (this.items().length) void this.sync();
      }
    };
    const visible = () => {
      if (document.visibilityState === 'visible' && this.online()) void this.sync();
    };
    effect(() => {
      this.session.profile();
      untracked(() => {
        this.refresh();
        this.failure.set('');
        this.sending.set(this.running !== undefined && this.running === this.owner());
        if (this.items().length) void this.sync();
      });
    });
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', visible);
    this.scope.onDestroy(() => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', visible);
    });
  }

  private owner() {
    const owner = this.session.owner;
    const user = this.profile()?.id;
    return !this.scope.destroyed && owner && user && belongsTo(owner, user) ? owner : undefined;
  }

  private refresh() {
    const owner = this.owner();
    this.items.set(owner ? listDrafts(owner) : []);
  }

  capture(title: string) {
    const owner = this.owner();
    if (!owner) {
      this.failure.set('No se pudo identificar la sesión. Conéctate para volver a intentarlo.');
      return false;
    }
    try {
      if (!enqueue(owner, title)) {
        this.failure.set('Escribe un título de entre 1 y 150 caracteres.');
        return false;
      }
      this.failure.set('');
      this.refresh();
      if (this.online()) void this.sync();
      return true;
    } catch {
      this.failure.set('No se pudo guardar el borrador en este navegador.');
      return false;
    }
  }

  discard(id: string) {
    const owner = this.owner();
    if (!owner || this.syncing()) return;
    discard(owner, id);
    this.refresh();
    if (!this.items().length) this.failure.set('');
  }

  async sync() {
    const owner = this.owner();
    if (!owner || !this.online() || owner === this.running) return;
    this.refresh();
    if (!this.items().length) return;
    this.running = owner;
    this.sending.set(true);
    this.failure.set('');
    try {
      const drain = () => this.drain(owner);
      if (navigator.locks) await navigator.locks.request('taskflow-drafts-' + owner, drain);
      else await drain();
    } catch {
      if (this.owner() === owner) {
        this.failure.set('No se pudo sincronizar. Conservamos los borradores en este dispositivo.');
      }
    } finally {
      if (this.running === owner) {
        this.running = undefined;
        this.sending.set(false);
        this.refresh();
      }
    }
  }

  private async drain(owner: string) {
    let changed = false;
    try {
      while (this.owner() === owner && this.online()) {
        const next = listDrafts(owner)[0];
        if (!next) break;
        const created = await firstValueFrom(
          this.http.post<{ id: string }>(
            '/api/tasks',
            { title: next.title },
            {
              headers: { 'Idempotency-Key': next.id },
              timeout: 15000,
            },
          ),
        );
        if (this.owner() !== owner) return;
        if (!created?.id) throw Error('La API no confirmó la creación de la tarea.');
        discard(owner, next.id);
        changed = true;
      }
    } finally {
      if (changed && this.owner() === owner) {
        this.cache.invalidate();
        this.synced.update((value) => value + 1);
      }
    }
  }
}
