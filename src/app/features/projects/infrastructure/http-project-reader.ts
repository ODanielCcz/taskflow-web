import { inject, Injectable } from '@angular/core';
import { ApiClient } from '@core/http/api-client';
import type { ProjectReader } from '../application/projects';
import type { Project } from '../domain/project';

@Injectable()
export class HttpProjectReader implements ProjectReader {
  private readonly api = inject(ApiClient);

  projects() {
    return this.api.request<Project[]>('GET', 'projects');
  }
}
