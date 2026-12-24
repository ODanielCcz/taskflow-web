import { canCreateIn, canReassign, isAssignmentOption } from './assignment';

const owner = { id: 'p', archived: false, role: 'OWNER' } as const;
const shared = { ...owner, id: 'q', role: 'EDITOR' } as const;
const readOnly = { ...owner, id: 's', role: 'VIEWER' } as const;
const archived = { ...owner, id: 'r', archived: true };
const projects = [owner, shared, readOnly, archived];

it('el botón y el selector ofrecen los mismos proyectos al crear', () => {
  expect(projects.filter(canCreateIn)).toEqual([owner, shared]);
  expect(projects.filter((project) => isAssignmentOption(project, undefined))).toEqual([
    owner,
    shared,
  ]);
  expect(canCreateIn(undefined)).toBe(false);
});

it('al editar conserva el proyecto original y solo permite mover entre proyectos propios activos', () => {
  expect(projects.filter((project) => isAssignmentOption(project, null))).toEqual([owner]);
  expect(projects.filter((project) => isAssignmentOption(project, 'r'))).toEqual([owner, archived]);
  expect(canReassign(projects, 'p')).toBe(true);
  expect(canReassign(projects, 'q')).toBe(false);
  expect(canReassign(projects, 's')).toBe(false);
  expect(canReassign([], 'p')).toBe(false);
  expect(canReassign(projects, null)).toBe(true);
});
