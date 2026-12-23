import { effect, inject, Injectable, signal } from '@angular/core';
import { Session } from '../../core/session';
interface Removal {
  id: string;
  title: string;
}
@Injectable({ providedIn: 'root' })
export class UndoQueue {
  private session = inject(Session);
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly pending = signal<Removal[]>([]);
  constructor() {
    effect(() => {
      if (!this.session.profile()) {
        for (const id of this.timers.keys()) this.dismiss(id);
        this.pending.set([]);
      }
    });
  }
  add(task: Removal) {
    this.dismiss(task.id);
    this.pending.update((list) => [...list, { id: task.id, title: task.title }]);
    this.resume(task.id);
  }
  pause(id: string) {
    clearTimeout(this.timers.get(id));
  }
  resume(id: string) {
    this.pause(id);
    this.timers.set(
      id,
      setTimeout(() => this.dismiss(id), 12000),
    );
  }
  dismiss(id: string) {
    this.pause(id);
    this.timers.delete(id);
    this.pending.update((list) => list.filter((t) => t.id !== id));
  }
}
