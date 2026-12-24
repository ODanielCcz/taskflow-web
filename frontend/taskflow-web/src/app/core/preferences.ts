import { HttpClient } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { View, views } from './navigation';
import { Session } from './session';

export type Theme = 'light' | 'dark' | 'system';
export interface PreferenceValues {
  timeZone: string | null;
  firstDayOfWeek: 0 | 1;
  initialView: View;
  theme: Theme;
  inAppNotifications: boolean;
  emailNotifications: boolean;
}

const url = '/api/users/me/preferences';
const updated = 'tf-preferences-updated';
const defaults: PreferenceValues = {
  timeZone: null,
  firstDayOfWeek: 1,
  initialView: 'hoy',
  theme: 'dark',
  inAppNotifications: true,
  emailNotifications: false,
};

function valid(value: PreferenceValues | null): value is PreferenceValues {
  return (
    !!value &&
    (value.timeZone === null || typeof value.timeZone === 'string') &&
    (value.firstDayOfWeek === 0 || value.firstDayOfWeek === 1) &&
    views.includes(value.initialView) &&
    ['dark', 'light', 'system'].includes(value.theme) &&
    typeof value.inAppNotifications === 'boolean' &&
    typeof value.emailNotifications === 'boolean'
  );
}

interface Snapshot {
  owner: string;
  values: PreferenceValues;
  confirmed: boolean;
}

@Injectable({ providedIn: 'root' })
export class Preferences {
  private readonly session = inject(Session);
  private readonly http = inject(HttpClient);
  private readonly snapshot = signal<Snapshot | null>(null);
  private readonly deviceTheme = signal<Theme>(
    localStorage.getItem('tf-theme') === 'light' ? 'light' : 'dark',
  );
  private readonly writing = signal<string | null>(null);
  private request?: { owner: string; result: Promise<PreferenceValues> };
  private revision = 0;

  private readonly current = computed(() => {
    const snapshot = this.snapshot();
    return this.session.profile() && snapshot?.owner === this.session.owner ? snapshot : null;
  });
  readonly value = computed(
    () =>
      this.current()?.values ?? {
        ...defaults,
        theme: this.session.profile() ? defaults.theme : this.deviceTheme(),
      },
  );
  readonly unavailable = computed(() => this.current()?.confirmed === false);
  readonly saving = computed(() => !!this.current() && this.writing() === this.current()?.owner);

  constructor() {
    const document = inject(DOCUMENT);
    const reload = () => {
      if (document.visibilityState === 'visible' && this.session.profile()) void this.load(true);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === updated) reload();
    };
    document.addEventListener('visibilitychange', reload);
    window.addEventListener('storage', onStorage);
    window.addEventListener('online', reload);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', reload);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('online', reload);
    });
  }

  load(refresh = false): Promise<PreferenceValues> {
    const owner = this.session.owner;
    if (!owner || !this.session.profile()) return Promise.resolve(defaults);
    if (this.request?.owner === owner) return this.request.result;
    if (this.saving() || (!refresh && this.current())) return Promise.resolve(this.value());
    const revision = ++this.revision;
    const result = firstValueFrom(this.http.get<PreferenceValues>(url, { timeout: 5000 }))
      .catch(() => null)
      .then((values) => {
        if (this.session.owner !== owner || revision !== this.revision) return defaults;
        this.request = undefined;
        if (valid(values)) this.snapshot.set({ owner, values, confirmed: true });
        else if (!this.current()) this.snapshot.set({ owner, values: defaults, confirmed: false });
        return this.value();
      });
    this.request = { owner, result };
    return result;
  }

  save(values: PreferenceValues) {
    return this.write('PUT', url, values);
  }

  async setTheme(theme: 'light' | 'dark') {
    const current = this.current();
    if (!current) {
      localStorage.setItem('tf-theme', theme);
      this.deviceTheme.set(theme);
      return true;
    }
    if (!current.confirmed) {
      this.snapshot.set({ ...current, values: { ...current.values, theme } });
      return false;
    }
    return this.write('PATCH', url + '/theme', { theme });
  }

  private async write(method: string, target: string, body: Partial<PreferenceValues>) {
    const current = this.current();
    if (!current?.confirmed || this.saving() || current.owner !== this.session.owner) return false;
    const owner = current.owner;
    this.writing.set(owner);
    ++this.revision;
    this.request = undefined;
    try {
      const values = await firstValueFrom(
        this.http.request<PreferenceValues>(method, target, { body, timeout: 10000 }),
      );
      if (!valid(values) || this.session.owner !== owner) return false;
      this.snapshot.set({ owner, values, confirmed: true });
      try {
        localStorage.setItem(updated, crypto.randomUUID());
      } catch {
        // Other tabs still refresh on visibility change if the storage quota is exhausted.
      }
      return true;
    } catch {
      return false;
    } finally {
      if (owner === this.writing()) this.writing.set(null);
    }
  }
}
