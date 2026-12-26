import { ownerAccess, viewerAccess } from '../../../../../testing/capabilities';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { QueryCache } from '@core/query-cache';
import { Project } from '../domain/project';
import { projectProviders } from '../providers';
import { SharingStore } from '@features/collaboration/state/sharing-store';
import { ProjectCatalog } from './project-catalog';

const draft = { name: 'Clases', color: '#7DE2B2', icon: 'book' };
const project: Project = {
  id: 'p',
  ownerId: 'u',
  ...draft,
  role: 'OWNER',
  capabilities: ownerAccess,
  archived: false,
  total: 3,
  completed: 1,
};
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup() {
  const session = { owner: 'first', profile: () => ({ id: 'u', name: 'Ana' }) };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      ...projectProviders,
      { provide: Session, useValue: session },
    ],
  });
  return {
    http: TestBed.inject(HttpTestingController),
    cache: vi.spyOn(TestBed.inject(QueryCache), 'invalidate'),
    catalog: TestBed.inject(ProjectCatalog),
    sharing: TestBed.inject(SharingStore),
  };
}
afterEach(() => TestBed.inject(HttpTestingController).verify());

it('los miembros sin propiedad no consultan invitaciones y una lectura anterior no sobrescribe el equipo', async () => {
  const { sharing, http } = setup();
  const a = sharing.open(project);
  const old = http.expectOne('/api/projects/p/members');
  const oldInvites = http.expectOne('/api/projects/p/invitations');
  const b = sharing.open({ ...project, id: 'q', role: 'VIEWER', capabilities: viewerAccess });
  http.expectOne('/api/projects/q/members').flush([{ id: 'u', name: 'Ana', role: 'VIEWER' }]);
  await b;
  old.flush([{ id: 'x', name: 'Otro', role: 'OWNER' }]);
  oldInvites.flush([{ id: 'a', email: 'other@example.org', role: 'EDITOR' }]);
  await a;
  expect(sharing.members().map((m) => m.id)).toEqual(['u']);
  expect(sharing.invited()).toEqual([]);
});

it('aceptar una invitación actualiza proyectos e invitaciones sin solicitar etiquetas', async () => {
  const { sharing, catalog, http, cache } = setup();
  const saved = sharing.respond('i', true);
  http.expectOne({ method: 'POST', url: '/api/invitations/i/accept' }).flush(null);
  await nextTurn();
  http
    .expectOne('/api/projects')
    .flush([{ ...project, role: 'VIEWER', capabilities: viewerAccess }]);
  http.expectOne('/api/invitations').flush([]);
  expect(await saved).toBe(true);
  expect(cache).toHaveBeenCalledOnce();
  expect(catalog.project('p')?.role).toBe('VIEWER');
});
