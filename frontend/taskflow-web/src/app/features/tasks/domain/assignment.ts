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

export function canSaveIn(project: Destination | undefined, originalId: OriginalProject) {
  if (!project) return false;
  return project.id === originalId
    ? project.capabilities?.editTasks === true
    : isAssignmentOption(project, originalId);
}

export function canEdit(task: Task) {
  return task.capabilities?.edit ?? task.editable ?? !task.projectId;
}

export function readOnly(task: Task): Task {
  return { ...task, editable: false, capabilities: { edit: false, reassign: false } };
}

// A permission change does not necessarily increment the task version.
export function reconcileTask(row: Task, detail: Task): Task {
  const latest = (detail.version ?? 0) > (row.version ?? 0) ? detail : row;
  if (canEdit(row) && canEdit(detail)) return latest;
  return canEdit(latest) ? readOnly(latest) : latest;
}

export type AccessSnapshot = ReadonlyMap<string, Project['capabilities']>;

export function restrictTask(task: Task, access: AccessSnapshot): Task | undefined {
  if (!task.projectId) return task;
  if (!access.has(task.projectId)) return undefined;
  return canEdit(task) && !access.get(task.projectId)?.editTasks ? readOnly(task) : task;
}

// A confirmed catalog may only restrict older rows. Restoring access needs a fresh server read.
export function restrictTasks(rows: Task[], access: AccessSnapshot): Task[] {
  const visible: Task[] = [];
  let changed = false;
  for (const task of rows) {
    const permitted = restrictTask(task, access);
    if (permitted !== task) changed = true;
    if (permitted) visible.push(permitted);
  }
  return changed ? visible : rows;
}
