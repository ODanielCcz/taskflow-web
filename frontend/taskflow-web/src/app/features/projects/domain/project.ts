import type { ProjectRole, SharedProject } from '@features/collaboration/domain/membership';

export interface ProjectDraft {
  name: string;
  color: string;
  icon: string;
}

export interface Project extends ProjectDraft {
  capabilities?: NonNullable<SharedProject['capabilities']> & {
    createTask: boolean;
    editTasks: boolean;
    reassignTasks: boolean;
    receiveTask: boolean;
    manageProject: boolean;
  };
  ownerName?: string;
  id: string;
  ownerId: string;
  archived: boolean;
  role: ProjectRole;
  total: number;
  completed: number;
}
