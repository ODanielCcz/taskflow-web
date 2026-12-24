import type { Project, ProjectDraft } from '../domain/project';

export abstract class ProjectReader {
  abstract projects(): Promise<Project[]>;
}

export abstract class ProjectWriter {
  abstract createProject(data: ProjectDraft): Promise<{ id: string }>;
  abstract updateProject(id: string, data: ProjectDraft & { archived: boolean }): Promise<void>;
}
