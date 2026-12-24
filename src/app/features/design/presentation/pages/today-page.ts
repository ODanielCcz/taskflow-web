import { Component, computed, signal } from '@angular/core';

import { LucideCalendarDays } from '@lucide/angular';

import { Workspace } from '@shared/ui/templates/workspace';
import { TaskList } from '../organisms/task-list';
import { TaskItem } from '../../domain/sample-task';

@Component({
  selector: 'app-today-page',
  imports: [Workspace, TaskList, LucideCalendarDays],
  template: `
    <app-workspace>
      <h1 class="flex items-center gap-3 text-4xl font-bold">
        <svg lucideCalendarDays aria-hidden="true" class="text-mint"></svg>

        Hoy
      </h1>

      <p aria-live="polite" class="my-5 font-mono text-sm text-muted">
        {{ completed() }} de {{ tasks().length }} completadas
      </p>

      <app-task-list [tasks]="tasks()" (toggled)="toggle($event)" />
    </app-workspace>
  `,
})
export class TodayPage {
  protected readonly tasks = signal<TaskItem[]>([
    {
      id: 1,
      title: 'Revisar la API',
      done: false,
    },
    {
      id: 2,
      title: 'Estudiar Angular',
      done: false,
    },
    {
      id: 3,
      title: 'Actualizar el README',
      done: true,
    },
  ]);

  protected readonly completed = computed(() => this.tasks().filter((task) => task.done).length);

  protected toggle(id: number) {
    this.tasks.update((items) =>
      items.map((task) => (task.id === id ? { ...task, done: !task.done } : task)),
    );
  }
}
