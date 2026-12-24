import { inject, Injectable } from '@angular/core';
import { MutationState } from '@core/state/requests';
import { ProjectWriter } from '../application/projects';
import type { Project, ProjectDraft } from '../domain/project';
import { ProjectCatalog } from './project-catalog';

@Injectable()
export class ProjectStore extends MutationState {
  private readonly api = inject(ProjectWriter);
  private readonly catalog = inject(ProjectCatalog);

  saveProject(data: ProjectDraft, original?: Project) {
    return this.save(
      () =>
        original
          ? this.api.updateProject(original.id, { ...data, archived: original.archived })
          : this.api.createProject(data),
      original ? 'Proyecto actualizado' : 'Proyecto creado',
      () => this.catalog.loadProjects(),
    );
  }

  archive({ id, name, color, icon, archived }: Project) {
    return this.save(
      () => this.api.updateProject(id, { name, color, icon, archived: !archived }),
      archived ? 'Proyecto restaurado' : 'Proyecto archivado',
      () => this.catalog.loadProjects(),
    );
  }
}
