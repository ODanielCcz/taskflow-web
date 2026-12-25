import {
  signal,
  createEnvironmentInjector,
  EnvironmentInjector,
  runInInjectionContext,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Session, Profile } from './session';
import { QueryCache } from './query-cache';
import { LiveUpdates } from './live';

class Socket extends EventTarget {
  static all: Socket[] = [];
  send = vi.fn();
  close = vi.fn();
  constructor(readonly url: string) {
    super();
    Socket.all.push(this);
  }
  open() {
    this.dispatchEvent(new Event('open'));
  }
  receive(data: string) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  stop(code = 1006) {
    this.dispatchEvent(new CloseEvent('close', { code }));
  }
}

function setup() {
  vi.useFakeTimers();
  Socket.all = [];
  vi.stubGlobal('WebSocket', Socket);
  const profile = signal<Profile | null>({ id: 'abc', name: 'Ana' });
  const session = {
    owner: 'first',
    token: 'access-token',
    profile,
    renew: vi.fn(async () => 'new-token'),
  };
  const invalidate = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      { provide: Session, useValue: session },
      { provide: QueryCache, useValue: { invalidate } },
    ],
  });
  const live = TestBed.inject(LiveUpdates);
  const listener = vi.fn();
  const busy = signal(false);
  const view = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
  runInInjectionContext(view, () => live.watch(listener, busy));
  TestBed.tick();
  function pass(ms = 250) {
    vi.advanceTimersByTime(ms);
    TestBed.tick();
  }
  function ready(s: Socket) {
    s.open();
    s.receive('ready');
    pass();
    listener.mockClear();
    invalidate.mockClear();
  }
  return { session, live, invalidate, listener, busy, view, pass, ready, first: Socket.all[0]! };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('envía la credencial por el canal del mismo origen y nunca por la URL', () => {
  const { first, live, listener, pass } = setup();
  TestBed.runInInjectionContext(() => live.watch(vi.fn()));
  expect(Socket.all).toHaveLength(1);
  expect(first.url).toBe(location.origin.replace(/^http/, 'ws') + '/api/live');
  expect(first.send).not.toHaveBeenCalled();
  first.receive('tasks');
  pass();
  expect(listener).not.toHaveBeenCalled();
  first.open();
  expect(first.send).toHaveBeenCalledExactlyOnceWith('access-token');
});

it('agrupa avisos, espera una escritura en vuelo y descarta una vista destruida', () => {
  const { first, ready, pass, listener, busy, view, invalidate } = setup();
  ready(first);
  busy.set(true);
  first.receive('tasks');
  first.receive('tasks');
  first.receive('access');
  pass();
  expect(listener).not.toHaveBeenCalled();
  busy.set(false);
  pass();
  expect(listener).toHaveBeenCalledExactlyOnceWith('sync');
  expect(invalidate).toHaveBeenCalledBefore(listener);
  first.receive('projects');
  view.destroy();
  pass();
  expect(listener).toHaveBeenCalledTimes(1);
});

it('ignora mensajes desconocidos, agrupa los iguales y no retiene el estado de la cuenta anterior', () => {
  const { first, ready, pass, listener, session, invalidate } = setup();
  ready(first);
  first.receive('inventado');
  first.receive('pulse');
  pass();
  expect(invalidate).not.toHaveBeenCalled();
  first.receive('tasks');
  first.receive('tasks');
  pass();
  expect(listener).toHaveBeenCalledExactlyOnceWith('tasks');
  first.receive('projects');
  session.profile.set(null);
  TestBed.tick();
  expect(first.close).toHaveBeenCalled();
  first.stop();
  first.receive('tasks');
  pass(60000);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(Socket.all).toHaveLength(1);
});

it('recupera cambios perdidos después de una desconexión sin duplicar conexiones', () => {
  const { first, ready, listener, pass } = setup();
  ready(first);
  first.stop();
  expect(Socket.all).toHaveLength(1);
  pass(3000);
  expect(Socket.all).toHaveLength(2);
  const next = Socket.all[1]!;
  next.open();
  next.receive('ready');
  first.receive('tasks');
  pass();
  expect(listener).toHaveBeenCalledExactlyOnceWith('sync');
});

it('renueva al expirar el acceso y no reconecta una sesión que ya terminó', async () => {
  const { first, ready, session, pass } = setup();
  ready(first);
  first.stop(4401);
  expect(session.renew).toHaveBeenCalledExactlyOnceWith('access-token', 'first');
  session.profile.set(null);
  TestBed.tick();
  await Promise.resolve();
  pass(5000);
  expect(Socket.all).toHaveLength(1);
});

it('detecta canales silenciosos y recupera la sesión al volver a tener red', () => {
  const { first, ready, pass } = setup();
  ready(first);
  pass(40000);
  first.receive('pulse');
  pass(35000);
  expect(first.close).not.toHaveBeenCalled();
  pass(35000);
  expect(first.close).toHaveBeenCalled();
  window.dispatchEvent(new Event('offline'));
  const count = Socket.all.length;
  pass(60000);
  expect(Socket.all).toHaveLength(count);
  window.dispatchEvent(new Event('online'));
  pass();
  expect(Socket.all).toHaveLength(count + 1);
});

it('reinicia el canal restaurado por el navegador y actualiza al volver a la pestaña', () => {
  const { first, ready, listener, pass } = setup();
  ready(first);
  window.dispatchEvent(new Event('pagehide'));
  expect(first.close).toHaveBeenCalledTimes(1);
  first.receive('tasks');
  pass(90000);
  expect(listener).not.toHaveBeenCalled();
  expect(Socket.all).toHaveLength(1);
  window.dispatchEvent(new Event('pageshow'));
  ready(Socket.all[1]!);
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  visibility.mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  pass();
  expect(listener).not.toHaveBeenCalled();
  visibility.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  pass();
  expect(listener).toHaveBeenCalledExactlyOnceWith('sync');
  expect(Socket.all).toHaveLength(2);
});

it('si la red bloquea el canal sigue leyendo por HTTP solo en primer plano hasta reconectar', () => {
  const { first, ready, pass, listener } = setup();
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  ready(first);
  first.stop();
  pass(32000);
  expect(listener).toHaveBeenCalledExactlyOnceWith('sync');
  visibility.mockReturnValue('hidden');
  pass(61000);
  expect(listener).toHaveBeenCalledTimes(1);
  const tries = Socket.all.length;
  // Some sockets have timed out while hidden. Authenticate the next actual attempt.
  for (let step = 0; step < 50 && Socket.all.length === tries; step++) pass(1000);
  expect(Socket.all.length).toBe(tries + 1);
  visibility.mockReturnValue('visible');
  ready(Socket.all.at(-1)!);
  pass(35000);
  expect(listener).not.toHaveBeenCalled();
});

it('usa el acceso renovado y descarta mensajes tardíos de una conexión reemplazada', async () => {
  const { first, ready, session, pass, listener } = setup();
  ready(first);
  session.renew.mockImplementation(async () => {
    session.token = 'renovado';
    return session.token;
  });
  first.stop(4401);
  await Promise.resolve();
  pass(3000);
  const second = Socket.all[1]!;
  ready(second);
  expect(second.send).toHaveBeenCalledExactlyOnceWith('renovado');
  first.stop(4401);
  first.receive('tasks');
  pass();
  expect(session.renew).toHaveBeenCalledTimes(1);
  expect(listener).not.toHaveBeenCalled();
});

it('avisa de cortes prolongados y permite actualizar sin recargar ni abrir otro canal', () => {
  const { first, ready, pass, listener, live, session } = setup();
  ready(first);
  first.stop();
  pass(2000);
  expect(live.delayed()).toBe(false);
  pass(4000);
  expect(live.delayed()).toBe(true);
  const count = Socket.all.length;
  live.refresh();
  pass();
  expect(listener).toHaveBeenCalledExactlyOnceWith('sync');
  expect(Socket.all).toHaveLength(count);
  ready(Socket.all.at(-1)!);
  expect(live.delayed()).toBe(false);
  session.profile.set(null);
  TestBed.tick();
  live.refresh();
  pass(60000);
  expect(live.delayed()).toBe(false);
  expect(listener).not.toHaveBeenCalled();
});

it('desconecta la última vista activa y vuelve a sincronizar al abrir otra', () => {
  const { first, ready, view, listener, live, pass, invalidate } = setup();
  ready(first);
  view.destroy();
  TestBed.tick();
  expect(first.close).toHaveBeenCalledTimes(1);
  first.receive('tasks');
  pass(60000);
  expect(listener).not.toHaveBeenCalled();
  expect(invalidate).not.toHaveBeenCalled();
  expect(live.delayed()).toBe(false);
  expect(Socket.all).toHaveLength(1);
  const next = vi.fn();
  TestBed.runInInjectionContext(() => live.watch(next));
  TestBed.tick();
  expect(Socket.all).toHaveLength(2);
  Socket.all[1]!.open();
  Socket.all[1]!.receive('ready');
  pass();
  expect(next).toHaveBeenCalledExactlyOnceWith('sync');
});
