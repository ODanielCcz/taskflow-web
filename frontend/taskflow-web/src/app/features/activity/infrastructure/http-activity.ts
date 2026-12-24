import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import { ActivityFilter, ActivityPage, ActivityReader } from '../application/activity-reader';

@Injectable()
export class HttpActivity implements ActivityReader {
  private readonly api = inject(ApiClient);

  activity(filter: ActivityFilter, page: number) {
    const params: Record<string, string | number> = { page, size: 30 };
    if (filter.projectId) params['projectId'] = filter.projectId;
    if (filter.taskId) params['taskId'] = filter.taskId;
    return this.api.request<ActivityPage>('GET', 'activity', undefined, params);
  }
}
