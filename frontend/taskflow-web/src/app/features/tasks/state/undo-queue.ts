import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { Session } from '@core/session';
interface Removal {
  id: string;
  title: string;
  projectId?: string | null;
}
@Injectable({ providedIn: 'root' })
export class UndoQueue {
  private session = inject(Session);
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly removals = signal<Removal[]>([]);
  readonly pending = this.removals.asReadonly();
  constructor() {
    const owner = computed(() => this.session.profile()?.id);
    effect((cleanup) => {
      owner();
      cleanup(() => {
        for (const timer of this.timers.values()) clearTimeout(timer);
        this.timers.clear();
        this.removals.set([]);
      });
    });
  }
  add(task: Removal) {
    this.dismiss(task.id);
    this.removals.update((list) => [
      ...list,
      { id: task.id, title: task.title, projectId: task.projectId },
    ]);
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
    this.removals.update((list) => list.filter((t) => t.id !== id));
  }
}
