import {
  ownerAccess,
  viewerAccess,
  editorAccess,
  archivedAccess,
} from '../../../../../testing/capabilities';
import { canCreateIn, canReassign, canSaveIn, isAssignmentOption } from './assignment';

const owner = { id: 'p', archived: false, role: 'OWNER', capabilities: ownerAccess } as const;
const shared = { ...owner, id: 'q', role: 'EDITOR', capabilities: editorAccess } as const;
const readOnly = { ...owner, id: 's', role: 'VIEWER', capabilities: viewerAccess } as const;
const archived = { ...owner, id: 'r', archived: true, capabilities: archivedAccess };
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

it('respeta las capacidades aunque la etiqueta del rol no cambie', () => {
  const limited = { ...owner, capabilities: viewerAccess };
  expect(canCreateIn(limited)).toBe(false);
  expect(canReassign([limited], limited.id)).toBe(false);
  expect(isAssignmentOption(limited, null)).toBe(false);
});

it('un proyecto sin capacidades no habilita altas ni traslados', () => {
  const missing = { id: owner.id };
  expect(canCreateIn(missing)).toBe(false);
  expect(canReassign([missing], missing.id)).toBe(false);
  expect(isAssignmentOption(missing, null)).toBe(false);
});

it('revalida la edición, el alta y el destino del traslado con las capacidades actuales', () => {
  expect(canSaveIn(archived, archived.id)).toBe(true);
  expect(canSaveIn(archived, undefined)).toBe(false);
  expect(canSaveIn(archived, null)).toBe(false);
  expect(canSaveIn(shared, shared.id)).toBe(true);
  expect(canSaveIn(shared, owner.id)).toBe(false);
  expect(canSaveIn(readOnly, readOnly.id)).toBe(false);
  expect(canSaveIn(owner, null)).toBe(true);
  expect(canSaveIn(undefined, owner.id)).toBe(false);
});
