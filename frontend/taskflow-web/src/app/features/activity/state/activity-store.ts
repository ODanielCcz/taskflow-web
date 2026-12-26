import { computed, inject, Injectable } from '@angular/core';
import { ActivityFilter, ActivityPage, ActivityReader } from '../application/activity-reader';
import { LatestQuery } from '@core/state/requests';
import { injectSessionCheck } from '@core/session';

@Injectable()
export class ActivityStore {
  private readonly api = inject(ActivityReader);
  private readonly active = injectSessionCheck();
  private readonly history = new LatestQuery<ActivityPage & { page: number }>();
  private filter: ActivityFilter = {};
  readonly items = computed(() => this.history.data()?.items ?? []);
  readonly more = computed(() => this.history.data()?.hasMore ?? false);
  readonly error = this.history.error;
  readonly loading = this.history.loading;

  load(filter: ActivityFilter) {
    this.filter = filter;
    return this.history.load(async () => ({ ...(await this.api.activity(filter, 0)), page: 0 }));
  }

  refresh() {
    const filter = this.filter;
    const last = this.history.data()?.page ?? 0;
    return this.history.load(async () => {
      let page = 0;
      let batch = await this.api.activity(filter, page);
      const items = new Map(batch.items.map((item) => [item.id, item]));
      while (batch.hasMore && page < last && filter === this.filter && this.active()) {
        page++;
        batch = await this.api.activity(filter, batch.nextBeforeId ?? page);
        for (const item of batch.items) items.set(item.id, item);
      }
      return { ...batch, page, items: [...items.values()] };
    }, true);
  }

  async next() {
    const current = this.history.data();
    if (!current?.hasMore || this.loading()) return;
    const page = current.page + 1;
    await this.history.load(async () => {
      const batch = await this.api.activity(this.filter, current.nextBeforeId ?? page);
      const items = new Map([...current.items, ...batch.items].map((item) => [item.id, item]));
      return { ...batch, page, items: [...items.values()] };
    }, true);
  }
}
