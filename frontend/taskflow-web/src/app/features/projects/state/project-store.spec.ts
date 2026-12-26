import { ownerAccess } from '../../../../../testing/capabilities';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { QueryCache } from '@core/query-cache';
import { vi } from 'vitest';
import { Ui } from '@core/ui';
import { Project } from '../domain/project';
import { projectProviders } from '../providers';
import { ProjectStore } from './project-store';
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
  const toast = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      ...projectProviders,
      { provide: Session, useValue: session },
      { provide: Ui, useValue: { toast } },
    ],
  });
  return {
    http: TestBed.inject(HttpTestingController),
    toast,
    cache: vi.spyOn(TestBed.inject(QueryCache), 'invalidate'),
    catalog: TestBed.inject(ProjectCatalog),
    editor: TestBed.inject(ProjectStore),
  };
}
afterEach(() => TestBed.inject(HttpTestingController).verify());

it('evita doble envío, invalida tareas y recarga cuando crea un proyecto', async () => {
  const { catalog, editor, http, cache } = setup();
  const result = editor.saveProject(draft);
  expect(await editor.saveProject(draft)).toBe(false);
  const post = http.expectOne({ method: 'POST', url: '/api/projects' });
  expect(post.request.body).toEqual(draft);
  post.flush({ id: 'p' }, { status: 201, statusText: 'Created' });
  await nextTurn();
  expect(editor.busy()).toBe(true);
  http.expectOne('/api/projects').flush([project]);
  expect(await result).toBe(true);
  expect(cache).toHaveBeenCalledOnce();
  expect(editor.busy()).toBe(false);
  expect(catalog.project('p')).toEqual(project);
});

it('archivar envía únicamente las propiedades mutables del proyecto y conserva el estado en conflicto', async () => {
  const { editor, http } = setup();
  const result = editor.archive(project);
  const put = http.expectOne({ method: 'PUT', url: '/api/projects/p' });
  expect(put.request.body).toEqual({ ...draft, archived: true });
  put.flush({ detail: 'Actualiza primero el proyecto.' }, { status: 409, statusText: 'Conflict' });
  expect(await result).toBe(false);
  expect(editor.writeError()).toBe('Actualiza primero el proyecto.');
  expect(editor.busy()).toBe(false);
});

it('separa la escritura confirmada del fallo de lectura posterior y evita repetir la creación', async () => {
  const { catalog, editor, http, toast } = setup();
  const saved = editor.saveProject(draft);
  http.expectOne({ method: 'POST', url: '/api/projects' }).flush({ id: project.id });
  await nextTurn();
  http.expectOne('/api/projects').flush({}, { status: 503, statusText: 'Unavailable' });
  expect(await saved).toBe(true);
  expect(toast).toHaveBeenCalledWith('Proyecto creado');
  expect(editor.writeError()).toBe('');
  expect(catalog.catalogError()).toBeTruthy();
  expect(editor.busy()).toBe(false);
});
