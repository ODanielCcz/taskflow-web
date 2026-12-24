import type { Project } from '@features/projects/domain/project';

type Destination = Pick<Project, 'id' | 'archived' | 'role'>;

// undefined indica un alta. null identifica una tarea personal sin proyecto.
type OriginalProject = string | null | undefined;

export function canCreateIn(project: Destination | undefined) {
  return !!project && !project.archived && (project.role === 'OWNER' || project.role === 'EDITOR');
}

export function canReassign(projects: readonly Destination[], originalId: OriginalProject) {
  return !originalId || projects.find((project) => project.id === originalId)?.role === 'OWNER';
}

export function isAssignmentOption(project: Destination, originalId: OriginalProject) {
  if (originalId === undefined) return canCreateIn(project);
  return project.id === originalId || (!project.archived && project.role === 'OWNER');
}
