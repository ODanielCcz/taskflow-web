import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Session } from '@core/session';
import { Ui } from '@core/ui';
import { taskProviders } from '../providers';
import { TaskStore } from './task-store';
import { Task } from '../domain/task';

const first: Task = {
  id: '1',
  title: 'Vuelo',
  description: 'Reservar',
  status: 'PENDING',
  priority: 'NORMAL',
  dueDate: '2028-02-29',
  category: 'Viaje',
  tags: ['avión'],
};
const plan = {
  priority: 'NORMAL',
  dueDate: '2028-02-29',
  category: 'Viaje',
  tags: ['avión'],
};
const today = '2028-01-01';
const counters = {
  today: 0,
  upcoming: 1,
  total: 1,
  completed: 0,
  overdue: 0,
  pending: 1,
  trash: 0,
  priorities: { HIGH: 0, NORMAL: 1, LOW: 0 },
};

function setup(authenticated = false) {
  const profile = authenticated ? { id: 'u', name: 'Test' } : null;
  const session = { owner: 'first', profile: () => profile };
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
  function page(params: Record<string, string>) {
    const call = http.expectOne((r) => r.url.startsWith('/api/tasks/page?'));
    const url = new URL(call.request.urlWithParams, 'https://example.org');
    expect(Object.fromEntries(url.searchParams)).toEqual({ size: '30', ...params });
    return call;
  }
  async function load(task: Task) {
    const loaded = store.load({ today, filter: { q: task.title } });
    http.expectOne((r) => r.url.includes('/page?')).flush({ items: [task], hasMore: false });
    http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
    await loaded;
  }
  return { http, store, load, session, page };
}

afterEach(() => TestBed.inject(HttpTestingController).verify());

it('descarta el detalle y sus subtareas si su proyecto desaparece antes de conocerlo', async () => {
  const { store, http } = setup(true);
  const selecting = store.select(first.id);
  const request = http.expectOne('/api/tasks/1/plan');
  store.enforceAccess([]);
  const task = { ...first, projectId: 'p', editable: true };
  request.flush({
    task,
    plan: { ...plan, projectId: 'p' },
    subtasks: [{ id: 's', title: 'Privada', done: false }],
  });
  await selecting;
  expect(store.current()).toBeUndefined();
  expect(store.selected()).toBeNull();
  expect(store.items()).toEqual([]);
  expect(store.unavailable()?.id).toBe(first.id);
  expect(await store.save(task, task)).toBe(false);
  http.expectNone((r) => r.method !== 'GET');
});

it('un detalle atrasado de solo lectura no sustituye los datos de una versión posterior', async () => {
  const { store, load, http } = setup(true);
  const newer = { ...first, version: 2, projectId: 'p', editable: true };
  await load(newer);
  const selecting = store.select(first.id, newer);
  http.expectOne('/api/tasks/1/plan').flush({
    task: { ...newer, title: 'Antes', version: 1, editable: false },
    plan: { ...plan, projectId: 'p' },
    subtasks: [],
  });
  await selecting;
  expect(store.current()?.title).toBe(newer.title);
  expect(store.current()?.version).toBe(2);
  expect(store.current()?.capabilities?.edit).toBe(false);
  expect(store.rows()[0]).toEqual(store.current());
});

it('descarta una página en vuelo si se revoca el proyecto antes de recibirla', async () => {
  const { store, http, page } = setup(true);
  const loading = store.load({ today, filter: { projectId: 'p' } });
  const request = page({ page: '0', projectId: 'p' });
  const counts = http.expectOne('/api/tasks/counters?day=' + today + '&projectId=p');
  store.enforceAccess([]);
  request.flush({ items: [{ ...first, projectId: 'p' }], hasMore: true });
  counts.flush(counters);
  await loading;
  expect(store.rows()).toEqual([]);
  expect(store.more()).toBe(false);
  expect(store.stats()).toBeNull();
  expect(store.loading()).toBe(false);
  expect(store.error()).toContain('proyecto');
});

it('una respuesta antigua no restablece un proyecto revocado en una vista mixta', async () => {
  const { store, http, page } = setup(true);
  const loading = store.load({ today, filter: {} });
  const request = page({ page: '0' });
  store.enforceAccess([]);
  request.flush({ items: [first, { ...first, id: '2', projectId: 'p' }], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await loading;
  expect(store.rows()).toEqual([first]);
});

it('propaga los permisos del detalle a la fila y bloquea acciones con una copia antigua', async () => {
  const { store, http, load } = setup(true);
  const previous = { ...first, version: 1, projectId: 'p', editable: true };
  await load(previous);
  const selecting = store.select(first.id, previous);
  const task = {
    ...previous,
    version: 2,
    title: 'Tren',
    editable: false,
    capabilities: { edit: false, reassign: false },
  };
  http
    .expectOne('/api/tasks/1/plan')
    .flush({ task, plan: { ...plan, projectId: 'p' }, subtasks: [] });
  await selecting;
  expect(store.current()).toEqual(task);
  expect(store.rows()).toEqual([task]);
  await store.change(first.id, 'trash');
  await store.move(previous, 'HIGH');
  expect(await store.save(previous, previous)).toBe(false);
  expect(await store.reschedule(previous, today)).toBe(false);
  http.expectNone((r) => r.method !== 'GET');
});

it('usa la versión más reciente sin retroceder cuando el detalle llega antes de la página', async () => {
  const { store, http, load, page } = setup(true);
  const task = { ...first, version: 1, projectId: 'p', editable: true };
  await load(task);
  const selecting = store.select(first.id, task);
  http
    .expectOne('/api/tasks/1/plan')
    .flush({ task, plan: { ...plan, projectId: 'p' }, subtasks: [] });
  await selecting;
  const refresh = store.refresh();
  const newer = { ...task, version: 2, title: 'Tren' };
  http.expectOne('/api/tasks/1/plan').flush({ task: newer, plan, subtasks: [] });
  await nextTurn();
  page({ q: task.title, page: '0' }).flush({ items: [task], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await refresh;
  expect(store.current()).toEqual(newer);
  expect(store.rows()).toEqual([newer]);
});

it('una recarga manual tardía no pierde una versión o una restricción recién leída en el panel', async () => {
  const { store, http, page, load } = setup(true);
  const row = { ...first, version: 1, projectId: 'p', editable: true };
  await load(row);
  const reload = store.load();
  const stale = page({ q: first.title, page: '0' });
  const totals = http.expectOne('/api/tasks/counters?day=' + today);
  const opening = store.select(row.id, row);
  const current = { ...row, title: 'Vuelo de regreso', version: 2, editable: false };
  http.expectOne('/api/tasks/1/plan').flush({ task: current, plan, subtasks: [] });
  await opening;
  stale.flush({ items: [row], hasMore: false });
  totals.flush(counters);
  await reload;
  expect(store.current()).toEqual(current);
  expect(store.rows()).toEqual([current]);
  expect(await store.save(row, row)).toBe(false);
});

it('al paginar una fila repetida no retrocede de versión ni recupera la edición', async () => {
  const { store, http, page } = setup(true);
  const row = { ...first, version: 2, projectId: 'club', editable: false };
  const initial = store.load({ today, filter: {} });
  page({ page: '0' }).flush({ items: [row], hasMore: true, nextCursor: 'siguiente' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await initial;
  const next = store.next();
  page({ cursor: 'siguiente' }).flush({
    items: [
      { ...row, version: 1, title: 'Anterior', editable: true },
      { ...first, id: '2' },
    ],
    hasMore: false,
  });
  await next;
  expect(store.rows()).toEqual([row, { ...first, id: '2' }]);
});

it('descarta resultados de la lista y el detalle al cambiar de sesión', async () => {
  const { store, http, session } = setup(true);
  const loading = store.load({ today, filter: {} });
  const selecting = store.select(first.id);
  session.owner = 'second';
  http.expectOne((r) => r.url.includes('/page?')).flush({ items: [first], hasMore: true });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  http
    .expectOne('/api/tasks/1/plan')
    .flush({ plan, subtasks: [{ id: 's', title: 'Pagar', done: false }] });
  await Promise.all([loading, selecting]);
  expect(store.rows()).toEqual([]);
  expect(store.stats()).toBeNull();
  expect(store.items()).toEqual([]);
});

it('no traslada el aviso de deshacer ni recarga datos de una sesión posterior', async () => {
  const { store, http, load, session } = setup(true);
  await load(first);
  const deleting = store.change(first.id, 'trash');
  session.owner = 'second';
  http.expectOne({ method: 'DELETE', url: '/api/tasks/1' }).flush(null);
  await nextTurn();
  const reloads = http.match((r) => r.url.startsWith('/api/tasks'));
  for (const call of reloads) call.flush({}, { status: 401, statusText: 'Unauthorized' });
  await deleting;
  expect(store.undo.pending()).toEqual([]);
  expect(reloads).toHaveLength(0);
});

it('un fallo del detalle no deja avisos en una vista nueva', async () => {
  const { http } = setup(true);
  const page = createEnvironmentInjector(taskProviders, TestBed.inject(EnvironmentInjector));
  const loading = page.get(TaskStore).select(first.id);
  page.destroy();
  http.expectOne('/api/tasks/1/plan').flush({}, { status: 503, statusText: 'Unavailable' });
  await loading;
  expect(TestBed.inject(Ui).notice()).toBe('');
});

it('incluye los datos de planificación en la creación y mantiene abierto el borrador rechazado', async () => {
  const { store, http, load } = setup();
  await load(first);
  const result = store.save({ ...first, title: 'Otro vuelo' });
  const request = http.expectOne({ url: '/api/tasks', method: 'POST' });
  expect(request.request.body).toEqual({ title: 'Otro vuelo', description: 'Reservar', plan });
  request.flush({}, { status: 400, statusText: 'Bad Request' });
  expect(await result).toBe(false);
  expect(store.rows()).toEqual([first]);
});

it('envía una edición completa con la versión abierta y recarga la versión actual si hay conflicto', async () => {
  const { store, http, load } = setup(true);
  await load(first);
  const result = store.save({ ...first, title: 'Bus', description: null, priority: 'HIGH' }, first);
  const request = http.expectOne((r) => r.method !== 'GET');
  expect(request.request.url).toBe('/api/tasks/1');
  expect(request.request.method).toBe('PUT');
  expect(request.request.body).toEqual({
    title: 'Bus',
    description: null,
    plan: { ...plan, priority: 'HIGH' },
    expected: { title: 'Vuelo', description: 'Reservar', plan },
  });
  request.flush({}, { status: 409, statusText: 'Conflict' });
  await nextTurn();
  const latest = { ...first, title: 'Vuelo directo' };
  http.expectOne((r) => r.url.includes('/page?')).flush({ items: [latest], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  expect(await result).toBe(false);
  expect(store.rows()).toEqual([latest]);
});

it('un cambio de prioridad rechazado no repone filas de otro filtro', async () => {
  const { store, http, load } = setup();
  await load(first);
  const moved = store.move(first, 'HIGH');
  const request = http.expectOne((r) => r.method !== 'GET');
  const second = { ...first, title: 'Otra', id: '2' };
  await load(second);
  request.flush({}, { status: 404, statusText: 'Not Found' });
  await moved;
  expect(store.rows()).toEqual([second]);
  expect(request.request.body).toEqual({ priority: 'HIGH' });
});

function nextTurn() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

it('bloquea el segundo guardado hasta que termine la recarga de la lista', async () => {
  const { store, http, load } = setup(true);
  await load(first);
  const result = store.save(first);
  http.expectOne({ url: '/api/tasks', method: 'POST' }).flush({ id: '2' });
  await nextTurn();
  const page = http.expectOne((r) => r.url.includes('/page?'));
  const stats = http.expectOne('/api/tasks/counters?day=' + today);
  expect(store.busy()).toBe(true);
  expect(await store.save(first)).toBe(false);
  http.expectNone({ url: '/api/tasks', method: 'POST' });
  page.flush({ items: [first, { ...first, id: '2' }], hasMore: false });
  stats.flush({ ...counters, total: 2 });
  expect(await result).toBe(true);
  expect(store.busy()).toBe(false);
  expect(store.rows()).toHaveLength(2);
});

it('comparte la clave de reintento del mismo borrador y guarda proyecto y recurrencia', async () => {
  const { store, http } = setup(true);
  const draft = { ...first, projectId: 'plan', recurrence: 'WEEKLY' as const };
  const attempt = store.save(draft);
  const sent = http.expectOne({ url: '/api/tasks', method: 'POST' });
  const key = sent.request.headers.get('Idempotency-Key');
  sent.error(new ProgressEvent('error'));
  expect(await attempt).toBe(false);
  const retry = store.save({ ...draft });
  const again = http.expectOne({ url: '/api/tasks', method: 'POST' });
  again.flush({ id: '2' });
  expect(await retry).toBe(true);
  expect(key).toMatch(/^[a-f0-9-]{36}$/);
  expect(again.request.headers.get('Idempotency-Key')).toBe(key);
  expect(again.request.body.plan).toEqual({ ...plan, projectId: 'plan', recurrence: 'WEEKLY' });
  const next = store.save(draft);
  const fresh = http.expectOne('/api/tasks');
  fresh.flush({ id: '3' });
  await next;
  expect(fresh.request.headers.get('Idempotency-Key')).not.toBe(key);
});

it('cada filtro actualiza solo los totales cuyo ámbito ha cambiado', async () => {
  const { store, http, page } = setup(true);
  const filter = { projectId: 'p', tag: 'viaje', on: today };
  const listing = { today, calendar: today, filter };
  const initial = store.load(listing);
  page({ page: '0', ...filter }).flush({ items: [], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today + '&projectId=p&tag=viaje').flush(counters);
  http.expectOne('/api/tasks/month?day=' + today + '&projectId=p&tag=viaje').flush({ [today]: 2 });
  await initial;
  const search = { ...filter, q: 'avion' };
  const text = store.load({ ...listing, filter: search }, 'filter');
  page({ page: '0', ...search }).flush({ items: [], hasMore: false });
  http.expectNone((r) => r.url.includes('/counters?'));
  http
    .expectOne('/api/tasks/month?day=' + today + '&projectId=p&q=avion&tag=viaje')
    .flush({ [today]: 1 });
  await text;
  expect(store.calendar()).toEqual({ [today]: 1 });
  const changed = { ...filter, tag: 'casa' };
  const tag = store.load({ ...listing, filter: changed }, 'filter');
  page({ page: '0', ...changed }).flush({ items: [], hasMore: false });
  http
    .expectOne('/api/tasks/counters?day=' + today + '&projectId=p&tag=casa')
    .flush({ ...counters, total: 3 });
  http.expectOne('/api/tasks/month?day=' + today + '&projectId=p&tag=casa').flush({});
  await tag;
  expect(store.stats()?.total).toBe(3);
  expect(store.calendar()).toEqual({});
});

it('los filtros no prolongan la vigencia de los totales ni recuperan permisos antiguos', async () => {
  const { store, http, page, load } = setup(true);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
  try {
    await load({ ...first, projectId: 'p' });
    async function search(q: string, expectedTotal?: number) {
      const loaded = store.load({ today, filter: { q } }, 'filter');
      page({ page: '0', q }).flush({ items: [], hasMore: false });
      if (expectedTotal !== undefined)
        http
          .expectOne('/api/tasks/counters?day=' + today)
          .flush({ ...counters, total: expectedTotal });
      else http.expectNone((r) => r.url.includes('/counters?'));
      await loaded;
    }
    clock.mockReturnValue(15000);
    await search('avion');
    expect(store.stats()?.total).toBe(1);
    clock.mockReturnValue(16000);
    await search('barco', 2);
    expect(store.stats()?.total).toBe(2);
    store.enforceAccess([]);
    await search('tren', 0);
    expect(store.stats()?.total).toBe(0);
  } finally {
    clock.mockRestore();
  }
});

it('el calendario y los contadores aplican los filtros del proyecto y la etiqueta', async () => {
  const { store, http } = setup();
  const ready = store.load({
    today,
    calendar: today,
    filter: { projectId: 'abc', tag: 'casa', on: today },
  });
  const calls = http.match((r) => r.method === 'GET');
  for (const req of calls)
    req.flush(req.request.url.includes('page?') ? { items: [], hasMore: false } : {});
  await ready;
  expect(calls).toHaveLength(3);
  for (const req of calls) {
    const parsed = new URL(req.request.url, 'https://example.org');
    expect(parsed.searchParams.get('projectId')).toBe('abc');
    expect(parsed.searchParams.get('tag')).toBe('casa');
    if (!parsed.pathname.endsWith('/page')) expect(parsed.searchParams.has('on')).toBe(false);
  }
});

it('deshace un cambio de fecha solo sobre la versión que dejó el movimiento', async () => {
  const { store, http } = setup(true);
  const task = { ...first, version: 6 };
  const change = store.reschedule(task, '2028-03-01');
  const sent = http.expectOne('/api/tasks/1/due-date');
  expect(sent.request.method).toBe('PATCH');
  expect(sent.request.body).toEqual({ dueDate: '2028-03-01', expectedVersion: 6 });
  sent.flush(null);
  await change;
  expect(store.dateUndo()?.title).toBe(task.title);
  const undo = store.undoDate();
  const revert = http.expectOne('/api/tasks/1/due-date');
  expect(revert.request.body).toEqual({ dueDate: task.dueDate, expectedVersion: 7 });
  revert.flush({ detail: 'La tarea cambió.' }, { status: 409, statusText: 'Conflict' });
  await undo;
  expect(store.dateUndo()).toBeNull();
  await store.reschedule({ ...task, editable: false }, '2028-04-01');
  http.expectNone('/api/tasks/1/due-date');
});

it('no reutiliza una tarea compartida al volver a abrirla tras una retirada de acceso', async () => {
  const { store, http } = setup(true);
  const task = { ...first, projectId: 'club', editable: true };
  const firstRead = store.select(task.id, task);
  http.expectOne('/api/tasks/1/plan').flush({
    plan: { ...plan, projectId: 'club' },
    subtasks: [{ id: 's', title: 'Material', done: false }],
  });
  await firstRead;
  await store.select(null);
  const again = store.select(task.id, task);
  http.expectOne('/api/tasks/1/plan').flush({}, { status: 404, statusText: 'Not Found' });
  await again;
  expect(store.selected()).toBeNull();
  expect(store.current()).toBeUndefined();
  expect(store.items()).toEqual([]);
});

it('vuelve a consultar las páginas compartidas al cambiar de vista antes de vencer la caché', async () => {
  const { store, http, load } = setup(true);
  const task = { ...first, projectId: 'club' };
  await load(task);
  const repeat = store.load();
  http.expectOne((r) => r.url.includes('/page?')).flush({ items: [], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today).flush({ ...counters, total: 0, pending: 0 });
  await repeat;
  expect(store.rows()).toEqual([]);
});

it('retira el aviso de deshacer solo al cambiar la misma tarea', async () => {
  const { store, http } = setup(true);
  const change = store.reschedule({ ...first, version: 6 }, '2028-03-01');
  http.expectOne('/api/tasks/1/due-date').flush(null);
  await change;
  const other = store.change('2', 'complete');
  http.expectOne('/api/tasks/2/complete').flush(null);
  await other;
  expect(store.dateUndo()?.id).toBe('1');
  const complete = store.change('1', 'complete');
  http.expectOne('/api/tasks/1/complete').flush(null);
  await complete;
  expect(store.dateUndo()).toBeNull();
});

it('descarta el detalle y los avisos si se pierde el acceso durante una escritura', async () => {
  const { store, http } = setup(true);
  const task = { ...first, projectId: 'club', editable: true, version: 6 };
  const selected = store.select(task.id, task);
  http.expectOne('/api/tasks/1/plan').flush({
    plan: { ...plan, projectId: 'club' },
    subtasks: [{ id: 's', title: 'Material', done: false }],
  });
  await selected;
  const move = store.reschedule({ ...task, dueDate: null, version: 5 }, task.dueDate!);
  http.expectOne('/api/tasks/1/due-date').flush(null);
  await move;
  expect(store.dateUndo()?.version).toBe(6);
  const edit = store.save({ ...task, title: 'Otro título' }, task);
  http.expectOne('/api/tasks/1').flush({}, { status: 403, statusText: 'Forbidden' });
  expect(await edit).toBe(false);
  expect(store.current()).toBeUndefined();
  expect(store.items()).toEqual([]);
  expect(store.dateUndo()).toBeNull();
});

it('avanza con el cursor literal, mantiene los filtros y actualiza las filas repetidas', async () => {
  const { store, http, page } = setup(true);
  const filter = { projectId: 'club', tag: 'viaje', q: 'A + B', priority: 'NORMAL', on: today };
  const cursor = 'a+/b=%23&q=otra#ñ';
  const start = store.load({ today, filter });
  page({ ...filter, page: '0' }).flush({ items: [first], hasMore: true, nextCursor: cursor });
  http.expectOne('/api/tasks/counters?day=' + today + '&projectId=club&tag=viaje').flush(counters);
  await start;
  const more = store.next();
  await store.next();
  const updated = { ...first, title: 'Vuelo directo' };
  const second = { ...first, id: '2' };
  page({ ...filter, cursor }).flush({ items: [updated, second], hasMore: true, nextCursor: '2' });
  await more;
  const end = store.next();
  page({ ...filter, cursor: '2' }).flush({ items: [], hasMore: false, nextCursor: null });
  await end;
  expect(store.rows()).toEqual([updated, second]);
  expect(store.more()).toBe(false);
  await store.next();
});

it('descarta el cursor tardío de otro filtro y vuelve a la página inicial al recargar', async () => {
  const { store, http, page } = setup();
  const start = store.load({ today, filter: { q: 'tren' } });
  page({ q: 'tren', page: '0' }).flush({ items: [], hasMore: true, nextCursor: 'anterior' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await start;
  const pending = store.next();
  const old = page({ q: 'tren', cursor: 'anterior' });
  const changed = store.load({ today, filter: { q: 'vuelo' } });
  page({ q: 'vuelo', page: '0' }).flush({ items: [first], hasMore: true, nextCursor: 'nuevo' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await changed;
  old.flush({ items: [{ ...first, id: 'viejo' }], hasMore: true, nextCursor: 'tardío' });
  await pending;
  expect(store.rows()).toEqual([first]);
  const more = store.next();
  page({ q: 'vuelo', cursor: 'nuevo' }).flush({ items: [], hasMore: true, nextCursor: 'otro' });
  await more;
  const reload = store.load();
  page({ q: 'vuelo', page: '0' }).flush({ items: [first], hasMore: true });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await reload;
  const next = store.next();
  page({ q: 'vuelo', page: '1' }).flush({ items: [], hasMore: false });
  await next;
});

it('ignora la página en curso y deja de solicitar datos si cambia la sesión', async () => {
  const { store, http, page, session } = setup(true);
  const start = store.load({ today, filter: {} });
  page({ page: '0' }).flush({ items: [first], hasMore: true, nextCursor: 'uno' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await start;
  const pending = store.next();
  const old = page({ cursor: 'uno' });
  session.owner = 'second';
  old.flush({ items: [{ ...first, id: '2' }], hasMore: true, nextCursor: 'dos' });
  await pending;
  expect(store.rows()).toEqual([first]);
  await store.next();
});

it('reintenta el mismo cursor tras un fallo temporal y usa el número si la API lo rechaza', async () => {
  const { store, http, page } = setup(true);
  const start = store.load({ today, filter: {} });
  page({ page: '0' }).flush({ items: [first], hasMore: true, nextCursor: 'uno' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await start;
  const more = store.next();
  const second = { ...first, id: '2' };
  page({ cursor: 'uno' }).flush({ items: [second], hasMore: true, nextCursor: 'dos' });
  await more;
  const failed = store.next();
  page({ cursor: 'dos' }).flush({}, { status: 503, statusText: 'Offline' });
  await failed;
  const retry = store.next();
  page({ cursor: 'dos' }).flush({}, { status: 400, statusText: 'Bad Request' });
  await retry;
  expect(store.rows()).toEqual([first, second]);
  expect(store.more()).toBe(true);
  const fallback = store.next();
  page({ page: '2' }).flush({ items: [{ ...first, id: '3' }], hasMore: false });
  await fallback;
  expect(store.rows().map((task) => task.id)).toEqual(['1', '2', '3']);
});

it('distingue un error temporal al paginar de la retirada de acceso al proyecto', async () => {
  const { store, http } = setup(true);
  const task = { ...first, projectId: 'club' };
  const loaded = store.load({ today, filter: { projectId: 'club' } });
  http
    .expectOne((request) => request.url.includes('/page?'))
    .flush({ items: [task], hasMore: true });
  http.expectOne('/api/tasks/counters?day=' + today + '&projectId=club').flush(counters);
  await loaded;
  const selected = store.select(task.id);
  http.expectOne('/api/tasks/1/plan').flush({
    plan: { ...plan, projectId: 'club' },
    subtasks: [{ id: '1', title: 'Club', done: false }],
  });
  await selected;
  const next = '/api/tasks/page?page=1&size=30&projectId=club';
  const temporary = store.next();
  await store.next();
  http.expectOne(next).flush({}, { status: 503, statusText: 'Offline' });
  await temporary;
  expect(store.more()).toBe(true);
  expect(store.current()?.id).toBe(task.id);
  expect(store.items()).toHaveLength(1);
  const revoked = store.next();
  http.expectOne(next).flush({}, { status: 403, statusText: 'Forbidden' });
  await revoked;
  expect(store.rows()).toEqual([]);
  expect(store.options()).toEqual([]);
  expect(store.more()).toBe(false);
  expect(store.stats()).toBeNull();
  expect(store.current()).toBeUndefined();
  expect(store.items()).toEqual([]);
  expect(store.unavailable()?.id).toBe(task.id);
  expect(store.error()).toBeTruthy();
});

it('conserva una sola petición de mostrar más durante la renovación y usa el cursor nuevo', async () => {
  const { store, page, http } = setup();
  const stats = '/api/tasks/counters?day=' + today;
  const loaded = store.load({ today, filter: {} });
  page({ page: '0' }).flush({ items: [first], hasMore: true, nextCursor: 'antes' });
  http.expectOne(stats).flush(counters);
  await loaded;

  const refresh = store.refresh();
  const current = page({ page: '0' });
  const currentStats = http.expectOne(stats);
  expect(store.appending()).toBe(false);
  const more = store.next();
  const repeated = store.next();
  expect(store.appending()).toBe(true);
  http.expectNone((r) => r.url.includes('/page?'));
  const updated = { ...first, title: 'Vuelo de ida' };
  current.flush({ items: [updated], hasMore: true, nextCursor: 'nuevo' });
  currentStats.flush(counters);
  await refresh;
  expect(store.appending()).toBe(true);
  const second = { ...first, id: '2' };
  page({ cursor: 'nuevo' }).flush({ items: [second], hasMore: false });
  await Promise.all([more, repeated]);
  expect(store.rows()).toEqual([updated, second]);
  expect(store.appending()).toBe(false);
  expect(store.more()).toBe(false);
});

it('cancela la continuación en espera si se cambia de filtro', async () => {
  const { store, page, http } = setup();
  const stats = '/api/tasks/counters?day=' + today;
  const loaded = store.load({ today, filter: {} });
  page({ page: '0' }).flush({ items: [first], hasMore: true, nextCursor: 'antes' });
  http.expectOne(stats).flush(counters);
  await loaded;
  const refresh = store.refresh();
  const stale = page({ page: '0' });
  const staleStats = http.expectOne(stats);
  const more = store.next();
  expect(store.appending()).toBe(true);

  const filtered = store.load({ today, filter: { q: 'tren' } });
  const train = { ...first, id: '3', title: 'Tren' };
  page({ q: 'tren', page: '0' }).flush({ items: [train], hasMore: true, nextCursor: 'tren' });
  http.expectOne(stats).flush(counters);
  await filtered;
  expect(store.appending()).toBe(false);

  stale.flush({ items: [first], hasMore: true, nextCursor: 'obsoleto' });
  staleStats.flush(counters);
  await Promise.all([refresh, more]);
  expect(store.rows()).toEqual([train]);
  expect(store.more()).toBe(true);
});

it('renueva todas las páginas visibles con los cursores nuevos sin vaciar la lista', async () => {
  const { store, page, http } = setup();
  const second = { ...first, id: '2' };
  const filter = { projectId: 'club', on: today, q: 'Vue' };
  const stats = '/api/tasks/counters?day=' + today + '&projectId=club';
  const calendar = '/api/tasks/month?day=' + today + '&projectId=club&q=Vue';
  const loaded = store.load({ today, filter, calendar: today });
  page({ ...filter, page: '0' }).flush({ items: [first], hasMore: true, nextCursor: 'antes' });
  http.expectOne(stats).flush(counters);
  http.expectOne(calendar).flush({});
  await loaded;
  const more = store.next();
  page({ ...filter, cursor: 'antes' }).flush({ items: [second], hasMore: false });
  await more;

  const refresh = store.refresh();
  expect(store.loading()).toBe(false);
  expect(store.rows()).toEqual([first, second]);
  const updated = { ...first, title: 'Vuelo de ida' };
  page({ ...filter, page: '0' }).flush({ items: [updated], hasMore: true, nextCursor: 'nuevo' });
  http.expectOne(stats).flush({ ...counters, total: 3 });
  http.expectOne(calendar).flush({ [today]: 3 });
  await nextTurn();
  expect(store.rows()).toEqual([first, second]);
  page({ ...filter, cursor: 'nuevo' }).flush({
    items: [updated, second],
    hasMore: true,
    nextCursor: 'siguiente',
  });
  await refresh;
  expect(store.rows()).toEqual([updated, second]);
  expect(store.stats()?.total).toBe(3);
  expect(store.calendar()).toEqual({ [today]: 3 });
  const end = store.next();
  page({ ...filter, cursor: 'siguiente' }).flush({ items: [], hasMore: false });
  await end;
});

it('conserva el panel fuera del filtro y actualiza sus permisos y subtareas sin cambiar el foco', async () => {
  const { store, http, load, page } = setup();
  await load(first);
  const selected = store.select(first.id);
  const item = { id: 's', title: 'Pagar', done: false };
  http.expectOne('/api/tasks/1/plan').flush({ plan, subtasks: [item] });
  await selected;

  const refresh = store.refresh();
  expect(store.reading()).toBe(false);
  expect(store.items()).toEqual([item]);
  page({ q: first.title, page: '0' }).flush({ items: [], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await nextTurn();
  expect(store.current()?.id).toBe(first.id);
  const task = { ...first, editable: false, title: 'Tren' };
  http.expectOne('/api/tasks/1/plan').flush({ task, plan, subtasks: [{ ...item, done: true }] });
  await refresh;
  expect(store.current()).toEqual(task);
  expect(store.items()[0]?.done).toBe(true);

  const revoked = store.refresh();
  http.expectOne('/api/tasks/1/plan').flush({}, { status: 404, statusText: 'Not Found' });
  page({ q: first.title, page: '0' }).flush({ items: [], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await revoked;
  expect(store.current()).toBeUndefined();
  expect(store.items()).toEqual([]);
  expect(store.unavailable()?.id).toBe(first.id);
});

it('un fallo al revalidar mantiene las filas y una respuesta tardía no altera el filtro nuevo', async () => {
  const { store, http, load, page } = setup();
  await load(first);
  const offline = store.refresh();
  page({ q: first.title, page: '0' }).flush({}, { status: 503, statusText: 'Offline' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await offline;
  expect(store.rows()).toEqual([first]);
  expect(store.error()).toBe('');
  const refresh = store.refresh();
  const previous = page({ q: first.title, page: '0' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  const second = { ...first, id: '2', title: 'Hotel' };
  await load(second);
  previous.flush({}, { status: 403, statusText: 'Forbidden' });
  await refresh;
  expect(store.rows()).toEqual([second]);
  expect(store.error()).toBe('');
});

it('no repone en la lista una tarea cuyo detalle acaba de denegar el acceso', async () => {
  const { store, http, load, page } = setup();
  await load(first);
  const selection = store.select(first.id);
  http.expectOne('/api/tasks/1/plan').flush({ task: first, plan, subtasks: [] });
  await selection;
  const refresh = store.refresh();
  http.expectOne('/api/tasks/1/plan').flush({}, { status: 403, statusText: 'Forbidden' });
  await nextTurn();
  page({ q: first.title, page: '0' }).flush({ items: [first], hasMore: false });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await refresh;
  expect(store.options()).toEqual([]);
  expect(store.selected()).toBeNull();
});

it('recupera por número una página visible si se rechaza su cursor al revalidar', async () => {
  const { store, http, page } = setup();
  const initial = store.load({ today, filter: {} });
  page({ page: '0' }).flush({ items: [first], hasMore: true });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await initial;
  const more = store.next();
  page({ page: '1' }).flush({ items: [{ ...first, id: '2' }], hasMore: false });
  await more;
  const refresh = store.refresh();
  page({ page: '0' }).flush({ items: [first], hasMore: true, nextCursor: 'invalid' });
  http.expectOne('/api/tasks/counters?day=' + today).flush(counters);
  await nextTurn();
  page({ cursor: 'invalid' }).flush({}, { status: 400, statusText: 'Bad Request' });
  await nextTurn();
  page({ page: '1' }).flush({ items: [{ ...first, id: '3' }], hasMore: false });
  await refresh;
  expect(store.rows().map((task) => task.id)).toEqual(['1', '3']);
});

it('ignora una denegación de otra página y conserva el detalle del filtro nuevo', async () => {
  const { store, http, load } = setup(true);
  const old = store.load({ today, filter: { projectId: 'old' } });
  const page = http.expectOne((req) => req.url.includes('/page?'));
  http.expectOne('/api/tasks/counters?day=' + today + '&projectId=old').flush(counters);
  await load(first);
  const selected = store.select(first.id);
  http.expectOne('/api/tasks/1/plan').flush({ plan, subtasks: [] });
  await selected;
  page.flush({}, { status: 404, statusText: 'Not found' });
  await old;
  expect(store.current()?.id).toBe(first.id);
  expect(store.rows()).toEqual([first]);
  expect(store.error()).toBe('');
  expect(store.unavailable()).toBeNull();
});

it('descarta el aviso de fecha si otra edición detecta un conflicto de versión', async () => {
  const { store, http } = setup();
  const move = store.reschedule({ ...first, version: 3 }, '2028-03-01');
  http.expectOne('/api/tasks/1/due-date').flush(null);
  await move;
  expect(store.dateUndo()?.version).toBe(4);
  const save = store.save({ ...first, title: 'Nuevo' }, { ...first, version: 4 });
  http.expectOne('/api/tasks/1').flush({}, { status: 409, statusText: 'Conflict' });
  expect(await save).toBe(false);
  expect(store.dateUndo()).toBeNull();
  await store.undoDate();
  http.expectNone('/api/tasks/1/due-date');
});
