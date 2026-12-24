import { computed, DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import { Reminder, Schedule } from '../domain/reminder';
import { Reminders } from '../application/reminders';
import { LatestQuery, MutationState } from '@core/state/requests';

@Injectable()
export class ReminderStore extends MutationState {
  private readonly api = inject(Reminders);
  private readonly inbox = new LatestQuery<Reminder[]>();
  readonly items = computed(() => this.inbox.data() ?? []);
  readonly due = computed(() => this.items().filter((item) => item.due));
  readonly error = this.inbox.error;
  readonly loading = this.inbox.loading;

  constructor() {
    super();
    const page = inject(DOCUMENT);
    const poll = () => {
      if (page.visibilityState === 'visible' && navigator.onLine && !this.busy() && !this.loading())
        void this.refresh();
    };
    const timer = setInterval(poll, 30000);
    page.addEventListener('visibilitychange', poll);
    window.addEventListener('online', poll);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      page.removeEventListener('visibilitychange', poll);
      window.removeEventListener('online', poll);
    });
  }

  forTask(id: string) {
    return this.items().find((item) => item.taskId === id);
  }

  refresh() {
    return this.inbox.load(async () => {
      const items = await this.api.list();
      if (!Array.isArray(items)) throw new Error('Invalid reminder list');
      return items;
    }, true);
  }

  protected override onAccessChange() {
    return this.refresh();
  }

  schedule(taskId: string, data: Schedule) {
    return this.save(
      () => this.api.schedule(taskId, data),
      'Recordatorio guardado',
      () => this.refresh(),
    );
  }

  dismiss(item: Reminder) {
    return this.save(
      () => this.api.dismiss(item.id),
      item.due ? 'Aviso descartado' : 'Recordatorio cancelado',
      () => this.refresh(),
    );
  }
}
