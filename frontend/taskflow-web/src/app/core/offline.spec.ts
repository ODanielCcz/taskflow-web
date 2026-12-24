import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { bindDrafts, clearDrafts, enqueue, listDrafts, sessionKey } from '../../pwa/drafts.js';
import { OfflineDrafts } from './offline';
import { QueryCache } from './query-cache';
import { Session } from './session';

const owner = 'session-a';

function setup() {
  localStorage.setItem(sessionKey, owner);
  bindDrafts(owner, 'user-a');
  const session = { owner, profile: signal({ id: 'user-a', name: 'Ana' }) };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: Session, useValue: session },
    ],
  });
  const invalidate = vi.spyOn(TestBed.inject(QueryCache), 'invalidate');
  const service = TestBed.inject(OfflineDrafts);
  const http = TestBed.inject(HttpTestingController);
  TestBed.tick();
  return { service, http, session, invalidate };
}

afterEach(() => {
  TestBed.inject(HttpTestingController).verify();
  clearDrafts(owner);
  clearDrafts('session-b');
  localStorage.removeItem(sessionKey);
});

it('reutiliza la misma clave al reintentar y actualiza la lista después de confirmar el envío', async () => {
  const { service, http, invalidate } = setup();
  const id = enqueue(owner, '  Comprar entradas ');
  const first = service.sync();
  const request = http.expectOne('/api/tasks');
  expect(request.request.body).toEqual({ title: 'Comprar entradas' });
  expect(request.request.headers.get('Idempotency-Key')).toBe(id);
  request.flush({}, { status: 503, statusText: 'Unavailable' });
  await first;
  expect(listDrafts(owner)).toHaveLength(1);
  expect(service.revision()).toBe(0);
  const second = service.sync();
  const retry = http.expectOne('/api/tasks');
  expect(retry.request.headers.get('Idempotency-Key')).toBe(id);
  retry.flush({ id: 't1' }, { status: 201, statusText: 'Created' });
  await second;
  expect(listDrafts(owner)).toEqual([]);
  expect(service.revision()).toBe(1);
  expect(invalidate).toHaveBeenCalledOnce();
});

it('descarta borradores ajenos tras cambiar de cuenta durante la sincronización', async () => {
  const { service, http, session } = setup();
  enqueue(owner, 'Uno');
  enqueue(owner, 'Dos');
  const syncing = service.sync();
  const first = http.expectOne('/api/tasks');
  localStorage.setItem(sessionKey, 'session-b');
  bindDrafts('session-b', 'user-b');
  session.owner = 'session-b';
  session.profile.set({ id: 'user-b', name: 'Bea' });
  first.flush({ id: 't1' }, { status: 201, statusText: 'Created' });
  await syncing;
  TestBed.tick();
  http.expectNone('/api/tasks');
  expect(service.pending()).toEqual([]);
  expect(service.revision()).toBe(0);
  expect(JSON.stringify(localStorage)).not.toContain('Dos');
});

it('no expone datos de una sesión caducada al volver a iniciar sesión con la misma marca', () => {
  setup();
  enqueue(owner, 'Privado');
  bindDrafts(owner, 'otro-usuario');
  expect(listDrafts(owner)).toEqual([]);
  expect(JSON.stringify(localStorage)).not.toContain('Privado');
});

it('valida los títulos y permite descartar un borrador sin escribir en la API', () => {
  const { service, http } = setup();
  window.dispatchEvent(new Event('offline'));
  expect(service.capture('   ')).toBe(false);
  expect(service.capture('x'.repeat(151))).toBe(false);
  expect(service.capture('Ver el calendario')).toBe(true);
  const item = service.pending()[0]!;
  expect(item.title).toBe('Ver el calendario');
  service.discard(item.id);
  expect(listDrafts(owner)).toEqual([]);
  expect(service.pending()).toEqual([]);
  http.expectNone('/api/tasks');
});
