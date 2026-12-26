import { canEdit } from '../../domain/assignment';
import { Component, computed, input, output } from '@angular/core';
import { fullDate, shortDate } from '@shared/calendar';
import type { LabelIndex } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { Task } from '../../domain/task';
import { priorities } from '../priorities';
import { TaskLabels } from './task-labels';

// Keep the same short command name and context in the list and on the board.
@Component({
  selector: 'app-task-trigger',
  imports: [TaskLabels],
  template: `
    @let t = task();
    <button
      class="text-left w-full"
      [class.line-through]="t.status === 'COMPLETED'"
      [class.text-muted]="t.status === 'COMPLETED'"
      [attr.data-task-id]="t.id"
      [attr.aria-description]="description()"
      [attr.aria-current]="selected() ? 'true' : null"
      [attr.aria-controls]="selected() ? 'task-panel' : null"
      (click)="pick.emit()"
    >
      {{ t.title }}
    </button>
    @if (board() && (t.category || t.dueDate)) {
      <small class="block">{{ t.category }} {{ t.dueDate ? shortDate(t.dueDate) : '' }}</small>
    }
    @if (project() || t.tags.length) {
      <app-task-labels
        class="mt-1"
        [compact]="true"
        [tags]="t.tags"
        [project]="project()"
        [labels]="labels()"
      />
    }
  `,
  styles: `
    :host {
      flex: 1;
      min-width: 0;
      min-height: 44px;
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-content: center;
      padding-block: 0.25rem;
    }
    button {
      min-height: 44px;
    }
    small {
      white-space: normal;
    }
    button::after {
      content: '';
      position: absolute;
      inset: 0;
    }
    @media (max-width: 540px) {
      :host {
        flex-basis: 35%;
      }
    }
  `,
})
export class TaskTrigger {
  readonly task = input.required<Task>();
  readonly selected = input.required<boolean>();
  readonly project = input<Project>();
  readonly labels = input.required<LabelIndex>();
  readonly board = input(false);
  readonly pick = output<void>();
  protected readonly shortDate = shortDate;
  protected readonly description = computed(() => {
    const task = this.task();
    return [
      task.status === 'COMPLETED' ? 'Completada' : 'Pendiente',
      !canEdit(task) && 'Solo lectura',
      'Prioridad ' + priorities[task.priority],
      task.dueDate ? 'Vence el ' + fullDate(task.dueDate) : 'Sin fecha',
      task.category,
      this.project() && 'Proyecto ' + this.project()?.name,
      task.tags.length && 'Etiquetas ' + task.tags.join(', '),
    ]
      .filter(Boolean)
      .join('. ');
  });
}
