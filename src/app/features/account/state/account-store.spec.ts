import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { Session } from '@core/session';
import { AccountStore } from './account-store';
import { accountProviders } from '../providers';

const settings = { email: 'test@example.org', verified: true, role: 'USER' };
const device = { id: '1', expiresAt: '2028-01-01T00:00:00Z' };
const base = '/api/users/me';

function setup() {
  const session = { owner: 'first', profile: signal({ id: 'a', name: 'Ana' }), clear: vi.fn() };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: Session, useValue: session },
      ...accountProviders,
    ],
  });
  const account = TestBed.inject(AccountStore);
  const http = TestBed.inject(HttpTestingController);
  return { account, http, session };
}

afterEach(() => TestBed.inject(HttpTestingController).verify());

it('distingue un fallo de sesiones de la lista vacía y conserva los ajustes al reintentar', async () => {
  const { account, http } = setup();
  const result = account.load();
  http.expectOne(base + '/settings').flush(settings);
  await new Promise((resolve) => setTimeout(resolve, 0));
  http.expectOne(base + '/sessions').flush({}, { status: 503, statusText: 'Unavailable' });
  await result;
  expect(account.settings()).toEqual(settings);
  expect(account.devices()).toBeNull();
  expect(account.busy()).toBe(false);
  const retry = account.retrySessions();
  http.expectNone(base + '/settings');
  http.expectOne(base + '/sessions').flush([device]);
  await retry;
  expect(account.devices()).toEqual([device]);
});

it('la respuesta tardía a revocar todo no cierra otra sesión', async () => {
  const { account, http, session } = setup();
  const result = account.revoke();
  const request = http.expectOne({ method: 'DELETE', url: base + '/sessions' });
  session.owner = 'second';
  request.flush(null);
  await result;
  expect(session.clear).not.toHaveBeenCalled();
});
