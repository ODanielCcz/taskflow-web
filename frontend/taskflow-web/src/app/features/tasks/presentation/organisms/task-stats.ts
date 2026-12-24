import { Component, input } from '@angular/core';
import { Stats } from '../../application/tasks';
import { levels, priorities } from '../priorities';

@Component({
  selector: 'app-task-stats',
  host: { class: 'stack' },
  template: `
    @let stats = data();
    <h2>{{ stats.completed }} de {{ stats.total }} completadas</h2>
    <progress
      aria-label="Completadas"
      class="w-full accent-mint"
      [value]="stats.completed"
      [max]="stats.total || 1"
    ></progress>
    <p>{{ stats.pending }} pendientes · {{ stats.overdue }} vencidas</p>
    <h2>Distribución por prioridad</h2>
    @for (level of levels; track level) {
      <div>
        {{ priorities[level] }} · {{ stats.priorities[level] }}
        <progress
          class="w-full accent-mint"
          [attr.aria-label]="priorities[level]"
          [value]="stats.priorities[level]"
          [max]="stats.total || 1"
        ></progress>
      </div>
    }
  `,
})
export class TaskStats {
  readonly data = input.required<Stats>();
  protected readonly levels = levels;
  protected readonly priorities = priorities;
}
