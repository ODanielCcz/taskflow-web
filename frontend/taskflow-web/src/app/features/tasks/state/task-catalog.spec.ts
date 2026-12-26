import { ownerAccess } from '../../../../../testing/capabilities';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { vi } from 'vitest';
import { Ui } from '@core/ui';
import { Project } from '@features/projects/domain/project';
import { taskProviders } from '../providers';
import { TaskCatalog } from './task-catalog';
import { ProjectCatalog } from '@features/projects/state/project-catalog';
import { LabelCatalog } from '@features/labels/state/label-catalog';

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
const label = { id: 'l', ownerId: 'u', name: 'Clase', color: '#64748B' };
function setup() {
  const session = { owner: 'first', profile: () => ({ id: 'u', name: 'Ana' }) };
  const toast = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      ...taskProviders,
      { provide: Session, useValue: session },
      { provide: Ui, useValue: { toast } },
    ],
  });
  return {
    http: TestBed.inject(HttpTestingController),
    toast,
    session,
    catalog: TestBed.inject(TaskCatalog),
    projects: TestBed.inject(ProjectCatalog),
    labels: TestBed.inject(LabelCatalog),
  };
}
afterEach(() => TestBed.inject(HttpTestingController).verify());

it('conserva etiquetas de distintos propietarios al fallar la lectura de proyectos', async () => {
  const { catalog, projects, http, toast } = setup();
  const load = catalog.loadCatalog();
  http.expectOne('/api/projects').flush({}, { status: 503, statusText: 'Service Unavailable' });
  http.expectOne('/api/tags').flush([label, { ...label, id: 'other', ownerId: 'other' }]);
  await load;
  expect(catalog.labels().map((tag) => tag.mine)).toEqual([true, false]);
  expect(catalog.labelsForFilter()).toEqual(['Clase']);
  expect(catalog.catalogError()).toBeTruthy();
  expect(toast).not.toHaveBeenCalled();
  const retry = projects.loadProjects();
  http.expectOne('/api/projects').flush([project]);
  await retry;
  expect(catalog.project('p')).toEqual(project);
  expect(catalog.catalogError()).toBe('');
});

it('ignora cargas fuera de orden y lecturas que pertenecen a otra sesión', async () => {
  const { catalog, projects, labels, http, session } = setup();
  const first = projects.loadProjects();
  const previous = http.expectOne('/api/projects');
  const second = projects.loadProjects();
  http.expectOne('/api/projects').flush([project]);
  await second;
  previous.flush([]);
  await first;
  expect(catalog.project('p')).toEqual(project);
  const late = labels.loadLabels();
  session.owner = 'second';
  http.expectOne('/api/tags').flush([label]);
  await late;
  expect(catalog.labels()).toEqual([]);
});
