import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { QueryCache } from '@core/query-cache';
import { labelProviders } from '../providers';
import { LabelStore } from './label-store';
import { LabelCatalog } from './label-catalog';

const label = { id: 'l', ownerId: 'u', name: 'Clase', color: '#64748B' };
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup() {
  const session = { owner: 'first', profile: () => ({ id: 'u', name: 'Ana' }) };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      ...labelProviders,
      { provide: Session, useValue: session },
    ],
  });
  return {
    http: TestBed.inject(HttpTestingController),
    cache: vi.spyOn(TestBed.inject(QueryCache), 'invalidate'),
    catalog: TestBed.inject(LabelCatalog),
    editor: TestBed.inject(LabelStore),
  };
}
afterEach(() => TestBed.inject(HttpTestingController).verify());

it('una etiqueta renombrada elimina el contenido obsoleto de la caché de tareas', async () => {
  const { catalog, editor, http, cache } = setup();
  const data = { name: 'Laboratorio', color: '#112233' };
  const saved = editor.saveLabel(data, label.id);
  const put = http.expectOne({ method: 'PUT', url: '/api/tags/l' });
  expect(put.request.body).toEqual(data);
  put.flush(null);
  await nextTurn();
  http.expectOne('/api/tags').flush([{ ...label, ...data }]);
  expect(await saved).toBe(true);
  expect(cache).toHaveBeenCalledOnce();
  expect(catalog.labelsForFilter()).toEqual(['Laboratorio']);
});
