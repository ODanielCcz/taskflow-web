import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import { ActivityFilter, ActivityPage, ActivityReader } from '../application/activity-reader';

@Injectable()
export class HttpActivity implements ActivityReader {
  private readonly api = inject(ApiClient);

  activity(filter: ActivityFilter, position: number | string) {
    const params: Record<string, string | number> = { size: 30 };
    params[typeof position === 'string' ? 'beforeId' : 'page'] = position;
    if (filter.projectId) params['projectId'] = filter.projectId;
    if (filter.taskId) params['taskId'] = filter.taskId;
    return this.api.request<ActivityPage>('GET', 'activity', undefined, { params });
  }
}
