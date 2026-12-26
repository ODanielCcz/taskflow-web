import { computed, inject, Injectable } from '@angular/core';
import { LabelCatalog } from '@features/labels/state/label-catalog';
import { ProjectCatalog } from '@features/projects/state/project-catalog';

@Injectable()
export class TaskCatalog {
  private readonly projectCatalog = inject(ProjectCatalog);
  private readonly labelCatalog = inject(LabelCatalog);
  readonly projects = this.projectCatalog.projects;
  readonly projectsById = this.projectCatalog.byId;
  readonly projectsReady = this.projectCatalog.ready;
  readonly loading = computed(() => this.projectCatalog.loading() || this.labelCatalog.loading());
  readonly labels = this.labelCatalog.labels;
  readonly labelIndex = this.labelCatalog.index;
  readonly labelsForFilter = this.labelCatalog.labelsForFilter;
  readonly catalogError = computed(
    () => this.projectCatalog.catalogError() || this.labelCatalog.catalogError(),
  );

  project(id?: string | null) {
    return this.projectCatalog.project(id);
  }

  loadCatalog(keepPrevious = false) {
    return Promise.all([
      this.projectCatalog.loadProjects(keepPrevious),
      this.labelCatalog.loadLabels(keepPrevious),
    ]);
  }
}
