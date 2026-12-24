import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { Profile, Session } from '@core/session';
import { UndoQueue } from './undo-queue';

it('limpia los avisos y los temporizadores si cambia el usuario sin pasar por una pantalla anónima', () => {
  const profile = signal<Profile | null>({ id: 'uno', name: 'Ana' });
  TestBed.configureTestingModule({ providers: [{ provide: Session, useValue: { profile } }] });
  const queue = TestBed.inject(UndoQueue);
  TestBed.tick();
  queue.add({ id: '1', title: 'Viaje' });
  profile.set({ id: 'uno', name: 'Ana QA' });
  TestBed.tick();
  expect(queue.pending()).toHaveLength(1);
  profile.set({ id: 'dos', name: 'Daniel' });
  TestBed.tick();
  expect(queue.pending()).toEqual([]);
});

it('pausa y reanuda la opción de deshacer sin duplicar avisos', () => {
  const profile = signal<Profile | null>({ id: 'uno', name: 'Ana' });
  TestBed.configureTestingModule({ providers: [{ provide: Session, useValue: { profile } }] });
  const queue = TestBed.inject(UndoQueue);
  TestBed.tick();
  vi.useFakeTimers();
  try {
    queue.add({ id: '1', title: 'Viaje' });
    queue.add({ id: '1', title: 'Viaje' });
    queue.pause('1');
    vi.advanceTimersByTime(12000);
    expect(queue.pending()).toHaveLength(1);
    queue.resume('1');
    vi.advanceTimersByTime(12000);
    expect(queue.pending()).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
