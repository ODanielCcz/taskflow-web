import { computed, inject, Injectable } from '@angular/core';

import { LatestQuery } from '@core/state/requests';
import { ProjectReader } from '../application/projects';
import type { Project } from '../domain/project';

@Injectable()
export class ProjectCatalog {
  private readonly api = inject(ProjectReader);
  private readonly projectList = new LatestQuery<Project[]>();
  readonly projects = computed(() => this.projectList.data() ?? []);
  readonly catalogError = this.projectList.error;
  readonly loading = this.projectList.loading;
  readonly hasSnapshot = computed(() => this.projectList.data() !== null);
  readonly ready = computed(() => this.hasSnapshot() && !this.loading() && !this.catalogError());
  readonly byId = computed<ReadonlyMap<string, Project>>(
    () => new Map(this.projects().map((project) => [project.id, project])),
  );

  project(id?: string | null) {
    return id ? this.byId().get(id) : undefined;
  }

  loadProjects(keepPrevious = false) {
    return this.projectList.load(async () => {
      const projects = await this.api.projects();
      if (!Array.isArray(projects)) throw new Error('Invalid projects response');
      return projects;
    }, keepPrevious);
  }
}
