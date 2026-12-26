import { editorAccess, viewerAccess } from '../../../../../../testing/capabilities';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { LiveEvent, LiveUpdates } from '@core/live';
import { Session } from '@core/session';
import { Ui } from '@core/ui';
import { Task } from '../../domain/task';
import { Desk } from './desk';

const project = {
  id: 'p',
  name: 'Viaje',
  color: '#123456',
  icon: 'book',
  archived: false,
  ownerId: 'otra',
  role: 'EDITOR',
  capabilities: editorAccess,
  total: 1,
  completed: 0,
};
const task: Task = {
  id: 't',
  title: 'Billetes',
  description: null,
  priority: 'NORMAL',
  status: 'PENDING',
  projectId: project.id,
  dueDate: null,
  category: null,
  tags: [],
  version: 1,
  editable: true,
};

async function setup() {
  let notify: (event: LiveEvent) => void = () => undefined;
  let busy = () => false;
  const live = {
    watch(listener: typeof notify, blocked: typeof busy) {
      notify = listener;
      busy = blocked;
    },
  };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: LiveUpdates, useValue: live },
      { provide: Session, useValue: { owner: 'one', profile: () => null } },
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const fixture = TestBed.createComponent(Desk);
  fixture.componentRef.setInput('view', 'tareas');
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  function list(row: Task = task, ...rest: Task[]) {
    http
      .expectOne((r) => r.url.startsWith('/api/tasks/page?'))
      .flush({ items: [row, ...rest], hasMore: false });
    http
      .expectOne((r) => r.url.startsWith('/api/tasks/counters?'))
      .flush({ total: 1 + rest.length });
  }
  function catalog(role = 'EDITOR') {
    http
      .expectOne('/api/projects')
      .flush([{ ...project, role, capabilities: role === 'EDITOR' ? editorAccess : viewerAccess }]);
    http.expectOne('/api/tags').flush([]);
  }
  function detail(row: Task) {
    http.expectOne('/api/tasks/t/plan').flush({ task: row, plan: row, subtasks: [] });
  }
  async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
  }
  list();
  catalog();
  http.expectOne('/api/tasks/reminders').flush([]);
  await settle();
  return {
    host,
    desk: fixture.componentInstance,
    http,
    notify,
    busy,
    detail,
    list,
    catalog,
    settle,
  };
}

afterEach(() => TestBed.inject(HttpTestingController).verify());

it('filtrar la lista conserva los contadores visibles y una sincronización los renueva', async () => {
  const { desk, http, notify, list, catalog, settle } = await setup();
  desk.priority.set('HIGH');
  await settle();
  http
    .expectOne((r) => r.url.includes('/page?') && r.url.includes('priority=HIGH'))
    .flush({ items: [], hasMore: false });
  http.expectNone((r) => r.url.includes('/counters?'));
  await settle();
  expect(desk.store.rows()).toEqual([]);
  expect(desk.store.stats()?.total).toBe(1);
  notify('sync');
  list({ ...task, priority: 'HIGH' }, { ...task, id: 't2', priority: 'HIGH' });
  catalog();
  http.expectOne('/api/tasks/reminders').flush([]);
  await settle();
  expect(desk.store.stats()?.total).toBe(2);
});

it('mantiene el borrador, el foco y la versión abierta hasta que se retira la edición', async () => {
  const { desk, host, http, notify, detail, list, catalog, settle } = await setup();
  desk.editTask(task);
  detail(task);
  await settle();
  const title = host.querySelector<HTMLInputElement>('input[name="title"]')!;
  title.focus();
  title.value = 'Mi borrador';
  title.dispatchEvent(new Event('input'));
  const remote = { ...task, version: 2, title: 'Cambio remoto' };
  notify('tasks');
  list(remote);
  detail(remote);
  catalog();
  http.expectOne('/api/tasks/reminders').flush([]);
  await settle();
  expect(document.activeElement).toBe(title);
  expect(title.value).toBe('Mi borrador');
  expect(desk.editing()?.original?.version).toBe(1);
  expect(desk.store.current()?.title).toBe(remote.title);
  notify('access');
  const readOnly = { ...remote, editable: false };
  list(readOnly);
  detail(readOnly);
  catalog('VIEWER');
  http.expectOne('/api/tasks/reminders').flush([]);
  await settle();
  expect(host.querySelector('app-editor')).toBeNull();
  expect(host.querySelector('app-detail')?.textContent).toContain('Solo lectura');
  expect(TestBed.inject(Ui).notice()).toContain('solo lectura');
});

it('comprueba el proyecto seleccionado en un alta al recuperar la conexión', async () => {
  const { desk, host, http, notify, busy, list, catalog, settle } = await setup();
  desk.create();
  await settle();
  const choice = host.querySelector<HTMLSelectElement>('app-editor app-project-select select')!;
  choice.value = project.id;
  choice.dispatchEvent(new Event('change'));
  expect(busy()).toBe(false);
  notify('sync');
  expect(busy()).toBe(true);
  list({ ...task, editable: false });
  catalog('VIEWER');
  http.expectOne('/api/tasks/reminders').flush([]);
  await settle();
  expect(host.querySelector('app-editor')).toBeNull();
  expect(busy()).toBe(false);
  expect(TestBed.inject(Ui).notice()).toContain('este proyecto');
});

it('conserva la subtarea escrita durante la sincronización y la descarta al pasar a solo lectura', async () => {
  const { desk, host, http, notify, detail, list, catalog, settle } = await setup();
  desk.pick(task.id);
  detail(task);
  await settle();
  const title = host.querySelector<HTMLInputElement>('[aria-label="Nueva subtarea"]')!;
  title.focus();
  title.value = 'Comprar';
  title.dispatchEvent(new Event('input'));
  notify('sync');
  list();
  detail(task);
  catalog();
  http.expectOne('/api/tasks/reminders').flush([]);
  await settle();
  expect(document.activeElement).toBe(title);
  expect(title.value).toBe('Comprar');
  notify('access');
  const readOnly = { ...task, editable: false };
  list(readOnly);
  detail(readOnly);
  catalog('VIEWER');
  http.expectOne('/api/tasks/reminders').flush([]);
  await settle();
  expect(host.querySelector('[aria-label="Nueva subtarea"]')).toBeNull();
  expect(desk.subtaskTitle()).toBe('');
});

it('cierra el editor si el detalle ya indica solo lectura al abrir desde una fila antigua', async () => {
  const { desk, host, detail, settle } = await setup();
  desk.editTask(task);
  detail({ ...task, editable: false });
  await settle();
  expect(host.querySelector('app-editor')).toBeNull();
  expect(host.querySelector('app-detail')?.textContent).toContain('Solo lectura');
});

it('retira solo las filas, el panel y los avisos del proyecto revocado aunque fallen sus lecturas', async () => {
  const { desk, http, host, detail, notify, list, catalog, settle } = await setup();
  const personal = { ...task, id: 'mine', title: 'Personal', projectId: null };
  const moved = { ...task, id: 'moved', title: 'Cambio de fecha' };
  const move = desk.store.reschedule(moved, '2028-04-11');
  http.expectOne('/api/tasks/moved/due-date').flush(null);
  await settle();
  list(task, personal);
  catalog();
  http.expectOne('/api/tasks/reminders').flush([]);
  await move;
  desk.store.undo.add({ ...task, id: 'trash', title: 'Papelera de grupo' });
  desk.store.undo.add({ ...personal, id: 'mine-trash' });
  desk.pick(task.id);
  detail(task);
  await settle();
  expect(desk.store.dateUndo()?.id).toBe(moved.id);
  expect(desk.store.undo.pending()).toHaveLength(2);
  expect(desk.store.current()?.id).toBe(task.id);

  notify('access');
  http.expectOne('/api/projects').flush([]);
  http.expectOne('/api/tags').flush([]);
  http.expectOne('/api/tasks/reminders').flush([]);
  const offline = { status: 503, statusText: 'Offline' };
  http.expectOne('/api/tasks/t/plan').flush({}, offline);
  http.expectOne((r) => r.url.startsWith('/api/tasks/page?')).flush({}, offline);
  http.expectOne((r) => r.url.startsWith('/api/tasks/counters?')).flush({}, offline);
  await settle();
  expect(desk.store.rows()).toEqual([personal]);
  expect(desk.store.options()).toEqual([personal]);
  expect(desk.store.current()).toBeUndefined();
  expect(desk.store.selected()).toBeNull();
  expect(desk.store.dateUndo()).toBeNull();
  expect(desk.store.undo.pending().map((item) => item.id)).toEqual(['mine-trash']);
  expect(host.textContent).not.toContain(task.title);
  expect(host.textContent).not.toContain('Papelera de grupo');
});

it('el catálogo retira el permiso de escritura de filas y detalle si la sincronización falla', async () => {
  const { desk, http, detail, notify, catalog, settle } = await setup();
  desk.editTask(task);
  detail(task);
  await settle();
  notify('sync');
  catalog('VIEWER');
  http.expectOne('/api/tasks/reminders').flush([]);
  const offline = { status: 503, statusText: 'Offline' };
  http.expectOne('/api/tasks/t/plan').flush({}, offline);
  http.expectOne((r) => r.url.startsWith('/api/tasks/page?')).flush({}, offline);
  http.expectOne((r) => r.url.startsWith('/api/tasks/counters?')).flush({}, offline);
  await settle();
  expect(desk.editing()).toBeNull();
  expect(desk.store.current()?.editable).toBe(false);
  expect(desk.store.rows()[0]?.editable).toBe(false);
});

it('oculta el proyecto al confirmarse la baja sin esperar lecturas lentas ni reponer sus filas', async () => {
  const { desk, http, detail, notify, settle } = await setup();
  desk.editTask(task);
  detail(task);
  await settle();
  notify('sync');
  const tags = http.expectOne('/api/tags');
  const reminders = http.expectOne('/api/tasks/reminders');
  const page = http.expectOne((r) => r.url.startsWith('/api/tasks/page?'));
  const stats = http.expectOne((r) => r.url.startsWith('/api/tasks/counters?'));
  const previous = http.expectOne('/api/tasks/t/plan');
  http.expectOne('/api/projects').flush([]);
  await settle();
  expect(desk.store.rows()).toEqual([]);
  expect(desk.store.selected()).toBeNull();
  expect(desk.editing()).toBeNull();
  page.flush({ items: [task], hasMore: false });
  stats.flush({ total: 1 });
  previous.flush({ task, plan: task, subtasks: [] });
  await settle();
  expect(desk.store.options()).toEqual([]);
  expect(desk.store.current()).toBeUndefined();
  tags.flush([]);
  reminders.flush([]);
  await settle();
  expect(desk.store.rows()).toEqual([]);
});

it('prioriza la pérdida de edición en detalle aunque la fila antigua siga siendo editable', async () => {
  const { desk, detail, settle, host } = await setup();
  desk.editTask(task);
  detail({ ...task, capabilities: { edit: false, reassign: false } });
  await settle();
  expect(desk.editing()).toBeNull();
  expect(host.querySelector('[aria-label="Nueva subtarea"]')).toBeNull();
});
