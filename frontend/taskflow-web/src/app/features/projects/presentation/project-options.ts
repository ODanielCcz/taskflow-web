import type { Choice } from '@shared/ui/molecules/choice-field';
import type { Project } from '../domain/project';

export function projectOptions(projects: readonly Project[]): Choice[] {
  return projects.map((project) => {
    const parts = [project.name];
    if (project.role !== 'OWNER') parts.push(project.ownerName || 'Compartido');
    if (project.archived) parts.push('Archivado');
    return { value: project.id, label: parts.join(' · ') };
  });
}
