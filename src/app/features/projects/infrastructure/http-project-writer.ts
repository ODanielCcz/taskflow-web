import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import type { ProjectWriter } from '../application/projects';
import type { ProjectDraft } from '../domain/project';

@Injectable()
export class HttpProjectWriter implements ProjectWriter {
  private readonly api = inject(ApiClient);

  createProject(data: ProjectDraft) {
    return this.api.request<{ id: string }>('POST', 'projects', data);
  }
  updateProject(id: string, data: ProjectDraft & { archived: boolean }) {
    return this.api.request('PUT', 'projects/' + id, data);
  }
}
