import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import { Reminder, Schedule } from '../domain/reminder';
import { Reminders } from '../application/reminders';

const base = 'tasks';

@Injectable()
export class HttpReminders extends Reminders {
  private readonly api = inject(ApiClient);

  // Whether an alert is due depends on the server clock, even without new writes.
  list() {
    return this.api.request<Reminder[]>('GET', base + '/reminders');
  }

  schedule(taskId: string, data: Schedule) {
    return this.api.request('PUT', base + '/' + taskId + '/reminder', data);
  }

  dismiss(id: string) {
    return this.api.request('DELETE', base + '/reminders/' + id);
  }
}
