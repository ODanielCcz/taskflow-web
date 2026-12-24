import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PreferenceValues, Preferences } from './preferences';
import { Session } from './session';
import { Ui } from './ui';

const url = '/api/users/me/preferences';
const remote: PreferenceValues = {
  timeZone: 'Pacific/Kiritimati',
  firstDayOfWeek: 0,
  initialView: 'tablero',
  theme: 'light',
  inAppNotifications: false,
  emailNotifications: true,
};

function setup() {
  const session = { owner: 'one', profile: signal({ id: 'a', name: 'Ana' }) };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: Session, useValue: session },
    ],
  });
  const preferences = TestBed.inject(Preferences);
  const http = TestBed.inject(HttpTestingController);
  const ui = TestBed.inject(Ui);
  const changeSession = () => {
    session.owner = 'two';
    session.profile.set({ id: 'b', name: 'Bea' });
  };
  return { preferences, http, ui, changeSession };
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
  document.documentElement.classList.remove('light');
  localStorage.removeItem('tf-theme');
});

it('comparte la lectura entre guardas y modifica únicamente el tema desde el menú', async () => {
  const { preferences, http, ui } = setup();
  const result = Promise.all([preferences.load(), preferences.load()]);
  http.expectOne({ url, method: 'GET' }).flush(remote);
  expect(await result).toEqual([remote, remote]);
  expect(ui.light()).toBe(true);
  const change = ui.theme();
  const patch = http.expectOne({ method: 'PATCH', url: url + '/theme' });
  expect(patch.request.body).toEqual({ theme: 'dark' });
  patch.flush({ ...remote, theme: 'dark' });
  await change;
  expect(ui.light()).toBe(false);
  expect(await preferences.load()).toEqual({ ...remote, theme: 'dark' });
  http.expectNone(url);
});

it('conserva los ajustes si falla el guardado y permite volver a intentarlo', async () => {
  const { preferences, http } = setup();
  const loading = preferences.load();
  http.expectOne(url).flush(remote);
  await loading;
  const next: PreferenceValues = { ...remote, firstDayOfWeek: 1, theme: 'system', timeZone: null };
  const failure = preferences.save(next);
  const request = http.expectOne({ method: 'PUT', url });
  expect(request.request.body).toEqual(next);
  request.flush(null, { status: 503, statusText: 'Unavailable' });
  expect(await failure).toBe(false);
  expect(preferences.value()).toEqual(remote);
  const retry = preferences.save(next);
  http.expectOne(url).flush(next);
  expect(await retry).toBe(true);
  expect(preferences.value()).toEqual(next);
});

it('ignora la respuesta de una sesión distinta y descarta cargas mal formadas', async () => {
  const { preferences, http, changeSession } = setup();
  const first = preferences.load();
  const pending = http.expectOne(url);
  changeSession();
  const second = preferences.load();
  http.expectOne(url).flush({ ...remote, initialView: '//example.org' });
  expect((await second).initialView).toBe('hoy');
  pending.flush(remote);
  await first;
  expect(preferences.value().theme).toBe('dark');
  expect(preferences.unavailable()).toBe(true);
  const retry = preferences.load(true);
  http.expectOne(url).flush(remote);
  expect(await retry).toEqual(remote);
  expect(preferences.unavailable()).toBe(false);
});
