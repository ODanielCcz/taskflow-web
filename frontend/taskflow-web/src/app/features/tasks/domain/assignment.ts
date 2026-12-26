import type { Task } from './task';
import type { Project } from '@features/projects/domain/project';

type Destination = Pick<Project, 'id' | 'capabilities'>;

// undefined indica un alta. null identifica una tarea personal sin proyecto.
type OriginalProject = string | null | undefined;

export function canCreateIn(project: Destination | undefined) {
  return project?.capabilities?.createTask === true;
}

export function canReassign(projects: readonly Destination[], originalId: OriginalProject) {
  return (
    !originalId ||
    projects.find((project) => project.id === originalId)?.capabilities?.reassignTasks === true
  );
}

export function isAssignmentOption(project: Destination, originalId: OriginalProject) {
  if (originalId === undefined) return canCreateIn(project);
  return project.id === originalId || project.capabilities?.receiveTask === true;
}

export function canEdit(task: Task) {
  return task.capabilities?.edit ?? task.editable ?? !task.projectId;
}

export function readOnly(task: Task): Task {
  return { ...task, editable: false, capabilities: { edit: false, reassign: false } };
}

export type AccessSnapshot = ReadonlyMap<string, Project['capabilities']>;

// A confirmed catalog may only restrict older rows. Restoring access needs a fresh server read.
export function restrictTasks(rows: Task[], access: AccessSnapshot): Task[] {
  const visible = rows.filter((task) => !task.projectId || access.has(task.projectId));
  let changed = visible.length !== rows.length;
  for (const [index, task] of visible.entries()) {
    if (!task.projectId || !canEdit(task) || access.get(task.projectId)?.editTasks) continue;
    visible[index] = readOnly(task);
    changed = true;
  }
  return changed ? visible : rows;
}
