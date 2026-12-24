import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { bindDrafts, clearDrafts, enqueue, listDrafts } from '../../pwa/drafts.js';
import { bearer, Session } from './session';

function setup() {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(withInterceptors([bearer])),
      provideHttpClientTesting(),
      provideRouter([]),
    ],
  });
  const http = TestBed.inject(HttpTestingController);
  const session = TestBed.inject(Session);
  localStorage.setItem('tf-login', 'original');
  return { session, http };
}

afterEach(() => {
  vi.restoreAllMocks();
  clearDrafts('original');
  localStorage.removeItem('tf-login');
  TestBed.inject(HttpTestingController).verify();
});

it('el rechazo de una renovación antigua no elimina la marca de una sesión más reciente', async () => {
  const { http, session } = setup();
  const result = session.restore();
  const pending = http.expectOne('/api/auth/refresh');
  localStorage.setItem('tf-login', 'otra');
  pending.flush(null, { status: 401, statusText: 'Unauthorized' });
  expect(await result).toBe(false);
  expect(localStorage.getItem('tf-login')).toBe('otra');
});

it('descarta un perfil tardío si otra pestaña cambió de sesión durante el arranque', async () => {
  const { http, session } = setup();
  const result = session.restore();
  http.expectOne('/api/auth/refresh').flush({ accessToken: 'original' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const profile = http.expectOne('/api/users/me');
  localStorage.setItem('tf-login', 'nueva');
  window.dispatchEvent(new StorageEvent('storage', { key: 'tf-login', newValue: 'nueva' }));
  profile.flush({ id: '1', name: 'Anterior' });
  expect(await result).toBe(false);
  expect(session.profile()).toBeNull();
  expect(session.token).toBeUndefined();
  expect(localStorage.getItem('tf-login')).toBe('nueva');
});

it('las renovaciones simultáneas comparten la petición y los 401 tardíos usan el nuevo token', async () => {
  const { http, session } = setup();
  const restored = session.restore();
  http.expectOne('/api/auth/refresh').flush({ accessToken: 'original' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  http.expectOne('/api/users/me').flush({ id: '1', name: 'Ana' });
  expect(await restored).toBe(true);
  const pending = [session.renew('original', 'original'), session.renew('original', 'original')];
  http.expectOne('/api/auth/refresh').flush({ accessToken: 'actual' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const verification = http.expectOne('/api/users/me');
  expect(verification.request.headers.get('Authorization')).toBe('Bearer actual');
  verification.flush({ id: '1', name: 'Ana' });
  expect(await Promise.all(pending)).toEqual(['actual', 'actual']);
  expect(await session.renew('original', 'original')).toBe('actual');
  http.expectNone('/api/auth/refresh');
});

it('rechaza una renovación de otra cuenta antes de repetir una escritura pendiente', async () => {
  const { http, session } = setup();
  const login = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const restored = session.restore();
  http.expectOne('/api/auth/refresh').flush({ accessToken: 'original' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  http.expectOne('/api/users/me').flush({ id: '1', name: 'Ana' });
  expect(await restored).toBe(true);
  enqueue('original', 'Privado');
  const renewing = session.renew('original', 'original');
  http.expectOne('/api/auth/refresh').flush({ accessToken: 'otro' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  http.expectOne('/api/users/me').flush({ id: '2', name: 'Bea' });
  await expect(renewing).rejects.toMatchObject({ status: 401 });
  expect(session.profile()).toBeNull();
  expect(session.token).toBeUndefined();
  expect(JSON.stringify(localStorage)).not.toContain('Privado');
  expect(login).toHaveBeenCalledWith('/login', { replaceUrl: true });
});

it('conserva la cola al fallar la red y la borra al expirar la sesión', async () => {
  const { http, session } = setup();
  bindDrafts('original', '1');
  enqueue('original', 'Privado');
  const temporaryFailure = session.restore();
  http.expectOne('/api/auth/refresh').flush(null, { status: 503, statusText: 'Unavailable' });
  expect(await temporaryFailure).toBe(false);
  expect(listDrafts('original')).toHaveLength(1);
  const expired = session.restore();
  http.expectOne('/api/auth/refresh').flush(null, { status: 401, statusText: 'Unauthorized' });
  expect(await expired).toBe(false);
  expect(localStorage.getItem('tf-login')).toBeNull();
  expect(JSON.stringify(localStorage)).not.toContain('Privado');
});

it('permite cancelar la salida antes de descartar los borradores', async () => {
  const { http, session } = setup();
  vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  const restored = session.restore();
  http.expectOne('/api/auth/refresh').flush({ accessToken: 'original' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  http.expectOne('/api/users/me').flush({ id: '1', name: 'Ana' });
  expect(await restored).toBe(true);
  enqueue('original', 'Privado');
  const answer = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  await session.logout();
  http.expectNone('/api/auth/logout');
  expect(listDrafts('original')).toHaveLength(1);
  const signingOut = session.logout();
  http.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
  await signingOut;
  expect(answer).toHaveBeenCalledTimes(2);
  expect(session.profile()).toBeNull();
  expect(JSON.stringify(localStorage)).not.toContain('Privado');
});

it('evita enviar un token viejo mientras llega el aviso de cambio de otra pestaña', async () => {
  const { http, session } = setup();
  const restored = session.restore();
  http.expectOne('/api/auth/refresh').flush({ accessToken: 'original' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  http.expectOne('/api/users/me').flush({ id: '1', name: 'Ana' });
  expect(await restored).toBe(true);
  localStorage.setItem('tf-login', 'otra');
  expect(session.owner).toBeUndefined();
  expect(session.token).toBeUndefined();
});
