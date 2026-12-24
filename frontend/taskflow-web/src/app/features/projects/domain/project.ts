import type { ProjectRole } from '@features/collaboration/domain/membership';

export interface ProjectDraft {
  name: string;
  color: string;
  icon: string;
}

export interface Project extends ProjectDraft {
  ownerName?: string;
  id: string;
  ownerId: string;
  archived: boolean;
  role: ProjectRole;
  total: number;
  completed: number;
}
