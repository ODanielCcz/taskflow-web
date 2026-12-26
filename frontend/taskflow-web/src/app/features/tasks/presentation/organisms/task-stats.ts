import { ProgressBar } from '@shared/ui/atoms/progress-bar';
import { Component, input } from '@angular/core';
import { Stats } from '../../application/tasks';
import { levels, priorities } from '../priorities';

@Component({
  selector: 'app-task-stats',
  host: { class: 'stack' },
  imports: [ProgressBar],
  template: `
    @let stats = data();
    <h2>{{ stats.completed }} de {{ stats.total }} completadas</h2>
    <app-progress-bar label="Completadas" [value]="stats.completed" [total]="stats.total" />
    <p>{{ stats.pending }} pendientes · {{ stats.overdue }} vencidas</p>
    <h2>Distribución por prioridad</h2>
    @for (level of levels; track level) {
      <div>
        {{ priorities[level] }} · {{ stats.priorities[level] }}
        <app-progress-bar
          [label]="priorities[level]"
          [value]="stats.priorities[level]"
          [total]="stats.total"
        />
      </div>
    }
  `,
})
export class TaskStats {
  readonly data = input.required<Stats>();
  protected readonly levels = levels;
  protected readonly priorities = priorities;
}
