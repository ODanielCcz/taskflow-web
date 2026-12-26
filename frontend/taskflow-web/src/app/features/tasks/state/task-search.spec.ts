import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Session } from '@core/session';
import { taskProviders } from '../providers';
import { TaskStore } from './task-store';

function setup() {
  vi.useFakeTimers();
  const session = { owner: 'first', profile: () => null };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      ...taskProviders,
      { provide: Session, useValue: session },
    ],
  });
  const store = TestBed.inject(TaskStore);
  const http = TestBed.inject(HttpTestingController);
  return { store, http, session };
}
afterEach(() => {
  vi.useRealTimers();
  TestBed.resetTestingModule();
});

it('cancela la petición anterior de la paleta en cuanto cambia la consulta', async () => {
  const { store, http } = setup();
  store.lookup('ca');
  await vi.advanceTimersByTimeAsync(245);
  http.expectNone(() => true);
  store.lookup('casa');
  await vi.advanceTimersByTimeAsync(250);
  const previous = http.expectOne('/api/tasks/page?page=0&size=30&q=casa');
  store.lookup('sol');
  expect(previous.cancelled).toBe(true);
  await vi.advanceTimersByTimeAsync(250);
  http.expectOne('/api/tasks/page?page=0&size=30&q=sol').flush({ items: [{ id: 'sun' }] });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.options().map((t) => t.id)).toEqual(['sun']);
  store.lookup('  ');
  expect(store.options()).toEqual([]);
  http.verify();
});

it('descarta resultados de otra sesión y termina la búsqueda al destruir la vista', async () => {
  const { store, http, session } = setup();
  store.lookup('rojo');
  await vi.advanceTimersByTimeAsync(250);
  const red = http.expectOne('/api/tasks/page?page=0&size=30&q=rojo');
  session.owner = 'other';
  red.flush({ items: [{ id: 'red' }] });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.options()).toEqual([]);
  session.owner = 'first';
  store.lookup('azul');
  await vi.advanceTimersByTimeAsync(250);
  const blue = http.expectOne('/api/tasks/page?page=0&size=30&q=azul');
  TestBed.resetTestingModule();
  expect(blue.cancelled).toBe(true);
});

it('solo expone señales de lectura para los datos y los avisos de tareas', () => {
  const { store } = setup();
  for (const value of [
    store.rows,
    store.busy,
    store.loading,
    store.changed,
    store.error,
    store.calendar,
    store.stats,
    store.items,
    store.reading,
    store.more,
    store.appending,
    store.selected,
    store.unavailable,
    store.dateUndo,
    store.undo.pending,
  ])
    expect('set' in value).toBe(false);
});

it('cancelar la paleta no cancela la lista que busca el mismo texto', async () => {
  const { store, http } = setup();
  const endpoint = '/api/tasks/page?page=0&size=30&q=texto';
  const load = store.load({ today: '2028-01-01', filter: { q: 'texto' } });
  const page = http.expectOne(endpoint);
  http.expectOne('/api/tasks/counters?day=2028-01-01').flush({});
  store.lookup('texto');
  await vi.advanceTimersByTimeAsync(250);
  const suggestions = http.expectOne(endpoint);
  store.lookup('');
  expect(suggestions.cancelled).toBe(true);
  expect(page.cancelled).toBe(false);
  page.flush({ items: [{ id: 'uno' }], hasMore: false });
  await load;
  expect(store.options().map((task) => task.id)).toEqual(['uno']);
  http.verify();
});

it('cancela las sugerencias pendientes al abrir la papelera y no consulta desde allí', async () => {
  const { store, http } = setup();
  store.lookup('activa');
  await vi.advanceTimersByTimeAsync(250);
  const search = http.expectOne('/api/tasks/page?page=0&size=30&q=activa');
  const load = store.load({ today: '2028-01-01', filter: { trash: true } });
  expect(search.cancelled).toBe(true);
  http.expectOne('/api/tasks/page?page=0&size=30&trash=true').flush({ items: [], hasMore: false });
  http.expectOne('/api/tasks/counters?day=2028-01-01').flush({});
  await load;
  store.lookup('otro');
  await vi.advanceTimersByTimeAsync(400);
  http.verify();
});

it('revalida las sugerencias abiertas y no repite la búsqueda si ya se cerró la paleta', async () => {
  const { store, http } = setup();
  store.lookup('viaje');
  await vi.advanceTimersByTimeAsync(250);
  const url = '/api/tasks/page?page=0&size=30&q=viaje';
  http.expectOne(url).flush({ items: [{ id: 'old' }] });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.options().map((task) => task.id)).toEqual(['old']);
  await store.refresh();
  expect(store.options()).toEqual([]);
  await vi.advanceTimersByTimeAsync(250);
  http.expectOne(url).flush({ items: [{ id: 'new' }] });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.options().map((task) => task.id)).toEqual(['new']);
  store.lookup('');
  await store.refresh();
  await vi.advanceTimersByTimeAsync(250);
  http.verify();
});

it('una búsqueda tardía no vuelve a mostrar tareas de un proyecto revocado', async () => {
  const { store, http } = setup();
  store.lookup('viaje');
  await vi.advanceTimersByTimeAsync(250);
  const pending = http.expectOne('/api/tasks/page?page=0&size=30&q=viaje');
  store.enforceAccess([]);
  pending.flush({ items: [{ id: 'personal' }, { id: 'privada', projectId: 'p', editable: true }] });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.options().map((task) => task.id)).toEqual(['personal']);
  store.lookup('nuevo');
  await vi.advanceTimersByTimeAsync(250);
  http.expectOne('/api/tasks/page?page=0&size=30&q=nuevo').flush({
    items: [{ id: 'compartida', projectId: 'p', editable: false }],
  });
  await vi.advanceTimersByTimeAsync(0);
  expect(store.options().map((task) => task.id)).toEqual(['compartida']);
  http.verify();
});
