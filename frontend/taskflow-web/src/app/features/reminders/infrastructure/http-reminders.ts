import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, catchError } from 'rxjs';
import { rethrowAccess } from '@core/http/access-error';
import { Reminder, Schedule } from '../domain/reminder';
import { Reminders } from '../application/reminders';

const base = '/api/tasks';

@Injectable()
export class HttpReminders extends Reminders {
  private readonly http = inject(HttpClient);

  // Whether an alert is due depends on the server clock, even without new writes.
  list() {
    return firstValueFrom(this.http.get<Reminder[]>(base + '/reminders'));
  }

  schedule(taskId: string, data: Schedule) {
    return firstValueFrom(
      this.http.put<void>(base + '/' + taskId + '/reminder', data).pipe(catchError(rethrowAccess)),
    );
  }

  dismiss(id: string) {
    return firstValueFrom(
      this.http.delete<void>(base + '/reminders/' + id).pipe(catchError(rethrowAccess)),
    );
  }
}
