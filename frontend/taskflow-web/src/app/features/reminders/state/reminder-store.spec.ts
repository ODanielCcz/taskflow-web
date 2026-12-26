import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { reminderProviders } from '../providers';
import { ReminderStore } from './reminder-store';

const inbox = '/api/tasks/reminders';
const reminder = {
  id: 'r1',
  taskId: '1',
  title: 'Una tarea',
  remindAt: '2028-02-28T18:00:00Z',
  due: true,
  emailStatus: null,
};

function setup() {
  const session = { owner: 'user1', profile: () => null };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      ...reminderProviders,
      { provide: Session, useValue: session },
    ],
  });
  return {
    session,
    store: TestBed.inject(ReminderStore),
    http: TestBed.inject(HttpTestingController),
  };
}
afterEach(() => TestBed.inject(HttpTestingController).verify());

it('conserva la nueva versión del recordatorio aunque la lectura anterior se reciba al final', async () => {
  const { store, http } = setup();
  const old = store.refresh();
  const stale = http.expectOne(inbox);
  const loading = store.refresh();
  http.expectOne(inbox).flush([{ ...reminder, id: 'r2', due: false }]);
  await loading;
  stale.flush([reminder]);
  await old;
  expect(store.forTask('1')?.id).toBe('r2');
  expect(store.due()).toHaveLength(0);
});

it('envía la hora civil y la zona sin convertirlas a la hora del navegador y descarta solo el aviso elegido', async () => {
  const { store, http } = setup();
  const data = { localTime: '2028-02-28T12:00', timeZone: 'America/Mexico_City' };
  const saved = store.schedule('1', data);
  const put = http.expectOne({ method: 'PUT', url: '/api/tasks/1/reminder' });
  expect(put.request.body).toEqual(data);
  put.flush(null);
  await Promise.resolve();
  http.expectOne(inbox).flush([reminder]);
  await saved;
  expect(store.due()).toEqual([reminder]);
  const removed = store.dismiss(reminder);
  http.expectOne({ method: 'DELETE', url: inbox + '/r1' }).flush(null);
  await Promise.resolve();
  http.expectOne(inbox).flush([]);
  await removed;
  expect(store.forTask('1')).toBeUndefined();
});

it('retira avisos tras una denegación de acceso y los conserva ante fallos temporales', async () => {
  const { store, http } = setup();
  const loaded = store.refresh();
  http.expectOne(inbox).flush([reminder]);
  await loaded;
  const offline = store.refresh();
  http.expectOne(inbox).flush({}, { status: 503, statusText: 'Unavailable' });
  await offline;
  expect(store.items()).toEqual([reminder]);
  const revoked = store.refresh();
  http.expectOne(inbox).flush({}, { status: 403, statusText: 'Forbidden' });
  await revoked;
  expect(store.items()).toEqual([]);
});

it('ignora datos tardíos si la sesión ya cambió', async () => {
  const { session, store, http } = setup();
  const loading = store.refresh();
  session.owner = 'user2';
  http.expectOne(inbox).flush([reminder]);
  await loading;
  expect(store.items()).toEqual([]);
  await store.dismiss(reminder);
  http.expectNone(inbox + '/r1');
});

it('muestra el rechazo de una hora inexistente sin ocultar los demás recordatorios', async () => {
  const { store, http } = setup();
  const loading = store.refresh();
  http.expectOne(inbox).flush([reminder]);
  await loading;
  const result = store.schedule('1', {
    localTime: '2028-03-12T02:30',
    timeZone: 'America/New_York',
  });
  http
    .expectOne('/api/tasks/1/reminder')
    .flush({ detail: 'Hora inexistente' }, { status: 400, statusText: 'Bad Request' });
  await result;
  expect(store.writeError()).toBe('Hora inexistente');
  expect(store.due()).toHaveLength(1);
  expect(store.busy()).toBe(false);
});

it('una pestaña desactualizada vuelve a consultar la bandeja si ya cambió el aviso', async () => {
  const { store, http } = setup();
  const first = store.refresh();
  http.expectOne(inbox).flush([reminder]);
  await first;
  const dismissed = store.dismiss(reminder);
  http
    .expectOne({ method: 'DELETE', url: inbox + '/r1' })
    .flush({}, { status: 404, statusText: 'Not Found' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  http.expectOne(inbox).flush([{ ...reminder, id: 'r2', due: false }]);
  expect(await dismissed).toBe(false);
  expect(store.writeError()).toBeTruthy();
  expect(store.forTask('1')?.id).toBe('r2');
  expect(store.due()).toHaveLength(0);
});
