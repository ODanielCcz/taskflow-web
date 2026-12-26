import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '@core/session';
import { activityProviders } from '../providers';
import { ActivityStore } from './activity-store';

function setup() {
  const session = { owner: 'first', profile: () => ({ id: 'u', name: 'Ana' }) };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      ...activityProviders,
      { provide: Session, useValue: session },
    ],
  });
  return {
    http: TestBed.inject(HttpTestingController),
    activity: TestBed.inject(ActivityStore),
  };
}
afterEach(() => TestBed.inject(HttpTestingController).verify());

it('continúa con el cursor exacto y usa el de la nueva primera página al revalidar', async () => {
  const { activity, http } = setup();
  const firstPage = () =>
    http.expectOne((r) => r.params.get('projectId') === 'p' && r.params.get('page') === '0');
  const following = (cursor: string) =>
    http.expectOne(
      (r) =>
        r.params.get('projectId') === 'p' &&
        r.params.get('beforeId') === cursor &&
        !r.params.has('page'),
    );
  const initial = activity.load({ projectId: 'p' });
  firstPage().flush({ items: [{ id: 3 }], hasMore: true, nextBeforeId: '9007199254740993' });
  await initial;
  const next = activity.next();
  following('9007199254740993').flush({ items: [{ id: 2 }], hasMore: false });
  await next;
  const refresh = activity.refresh();
  firstPage().flush({ items: [{ id: 4 }], hasMore: true, nextBeforeId: '4' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  following('4').flush({ items: [{ id: 3 }], hasMore: true, nextBeforeId: '3' });
  await refresh;
  const last = activity.next();
  following('3').flush({ items: [{ id: 2 }], hasMore: false });
  await last;
  expect(activity.items().map((item) => item.id)).toEqual([4, 3, 2]);
  expect(activity.more()).toBe(false);
});

it('el historial pagina por filtro y descarta resultados tardíos sin revelar tareas previas', async () => {
  const { activity, http } = setup();
  const old = activity.load({ projectId: 'p' });
  const previous = http.expectOne((r) => r.params.get('projectId') === 'p');
  const current = activity.load({ taskId: 'a' });
  const request = http.expectOne((r) => r.params.get('taskId') === 'a');
  expect(request.request.params.get('size')).toBe('30');
  request.flush({ items: [{ id: 3 }], hasMore: true });
  await current;
  previous.flush({ items: [{ id: 5 }], hasMore: false });
  await old;
  const next = activity.next();
  http
    .expectOne((r) => r.params.get('taskId') === 'a' && r.params.get('page') === '1')
    .flush({ items: [{ id: 3 }, { id: 2 }], hasMore: false });
  await next;
  expect(activity.items().map((item) => item.id)).toEqual([3, 2]);
  expect(activity.more()).toBe(false);
  const forbidden = activity.load({ projectId: 'revoked' });
  expect(activity.items()).toEqual([]);
  http
    .expectOne((r) => r.params.get('projectId') === 'revoked')
    .flush({}, { status: 403, statusText: 'Forbidden' });
  await forbidden;
  expect(activity.error()).toBeTruthy();
});

it('conserva el historial al fallar la red y lo retira cuando se revoca el acceso', async () => {
  const { activity, http } = setup();
  const start = activity.load({ projectId: 'p' });
  http
    .expectOne((r) => r.params.get('projectId') === 'p')
    .flush({ items: [{ id: 1 }], hasMore: true });
  await start;
  const unavailable = activity.next();
  http
    .expectOne((r) => r.params.get('page') === '1')
    .flush({}, { status: 503, statusText: 'Unavailable' });
  await unavailable;
  expect(activity.error()).toBeTruthy();
  expect(activity.items()).toHaveLength(1);
  const revoked = activity.next();
  http
    .expectOne((r) => r.params.get('page') === '1')
    .flush({}, { status: 404, statusText: 'Not found' });
  await revoked;
  expect(activity.error()).toBeTruthy();
  expect(activity.items()).toEqual([]);
  expect(activity.more()).toBe(false);
});

it('revalida el historial completo hasta la página abierta y conserva el filtro', async () => {
  const { activity, http } = setup();
  const page = (index: number) =>
    http.expectOne((r) => r.params.get('taskId') === 'a' && r.params.get('page') === String(index));
  const initial = activity.load({ taskId: 'a' });
  page(0).flush({ items: [{ id: 3 }], hasMore: true });
  await initial;
  const more = activity.next();
  page(1).flush({ items: [{ id: 2 }], hasMore: false });
  await more;
  const live = activity.refresh();
  expect(activity.items().map((item) => item.id)).toEqual([3, 2]);
  page(0).flush({ items: [{ id: 4 }], hasMore: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  page(1).flush({ items: [{ id: 4 }, { id: 3 }], hasMore: true });
  await live;
  expect(activity.items().map((item) => item.id)).toEqual([4, 3]);
  const end = activity.next();
  page(2).flush({ items: [{ id: 2 }], hasMore: false });
  await end;
  expect(activity.items().map((item) => item.id)).toEqual([4, 3, 2]);
});
