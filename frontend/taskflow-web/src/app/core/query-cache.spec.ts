import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { Session } from './session';
import { QueryCache } from './query-cache';
function setup() {
  const profile = signal({ id: '1', name: 'Ana' });
  TestBed.configureTestingModule({ providers: [{ provide: Session, useValue: { profile } }] });
  return { profile, cache: TestBed.inject(QueryCache) };
}
it('comparte peticiones concurrentes y descarta datos después de escribir o cambiar de sesión', async () => {
  const { profile, cache } = setup();
  const load = vi.fn(async () => profile().id);
  const read = () => cache.read('tasks', load);
  await Promise.all([read(), read()]);
  expect(load).toHaveBeenCalledTimes(1);
  cache.invalidate();
  await read();
  profile.set({ id: '2', name: 'Luis' });
  expect(await read()).toBe('2');
  expect(load).toHaveBeenCalledTimes(3);
});
it('no retiene errores ni respuestas expiradas', async () => {
  const { cache } = setup();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(10);
  try {
    await expect(
      cache.read('a', async () => {
        throw Error('offline');
      }),
    ).rejects.toThrow('offline');
    expect(await cache.read('a', async () => 1)).toBe(1);
    clock.mockReturnValue(16000);
    expect(await cache.read('a', async () => 2)).toBe(2);
  } finally {
    clock.mockRestore();
  }
});
