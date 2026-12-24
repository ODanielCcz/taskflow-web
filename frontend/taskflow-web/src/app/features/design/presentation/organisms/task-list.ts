import { Component, input, output } from '@angular/core';

import { TaskItem } from '../../domain/sample-task';
import { TaskRow } from '../molecules/task-row';

@Component({
  selector: 'app-task-list',
  imports: [TaskRow],
  template: `
    <ul class="grid gap-3">
      @for (task of tasks(); track task.id) {
        <li>
          <app-task-row [task]="task" (toggled)="toggled.emit($event)" />
        </li>
      } @empty {
        <li>No tienes tareas para hoy.</li>
      }
    </ul>
  `,
})
export class TaskList {
  readonly tasks = input.required<readonly TaskItem[]>();

  readonly toggled = output<number>();
}
