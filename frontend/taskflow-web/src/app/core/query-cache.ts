import { inject, Injectable } from '@angular/core';
import { Session, Profile } from './session';
import { queryFreshnessMs } from './query-freshness';

interface Entry {
  until: number;
  response: Promise<unknown>;
}
@Injectable({ providedIn: 'root' })
export class QueryCache {
  private session = inject(Session);
  private buckets = new WeakMap<Profile, Map<string, Entry>>();
  invalidate() {
    this.buckets = new WeakMap();
  }
  read<T>(
    key: string,
    load: () => Promise<T>,
    reusable: (value: T) => boolean = () => true,
  ): Promise<T> {
    const profile = this.session.profile();
    if (!profile) return load();
    const cache = this.buckets.get(profile) ?? new Map<string, Entry>();
    this.buckets.set(profile, cache);
    const entry = cache.get(key);
    if (entry && entry.until > Date.now()) return entry.response as Promise<T>;
    cache.delete(key);
    if (cache.size >= 48) cache.delete(cache.keys().next().value!);
    const forget = () => {
      if (cache.get(key)?.response === response) cache.delete(key);
    };
    // A result can be shared by concurrent callers without retaining it for a later visit.
    const response = load()
      .then((value) => {
        if (!reusable(value)) forget();
        return value;
      })
      .catch((error: unknown) => {
        forget();
        throw error;
      });
    cache.set(key, { until: Date.now() + queryFreshnessMs, response });
    return response;
  }
}
