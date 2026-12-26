import { canEdit } from '../../domain/assignment';
import { levels, priorities } from '../priorities';
import { Component, input, output } from '@angular/core';
import { CdkMenuModule } from '@angular/cdk/menu';
import {
  LucideCheck,
  LucideFlag,
  LucidePanelRightOpen,
  LucidePencil,
  LucideTrash2,
} from '@lucide/angular';
import { Priority, Task } from '../../domain/task';

export type TaskAction =
  { kind: 'open' | 'edit' | 'complete' | 'trash' } | { kind: 'priority'; level: Priority };
@Component({
  selector: 'app-task-menu',
  imports: [
    CdkMenuModule,
    LucideCheck,
    LucidePencil,
    LucideTrash2,
    LucideFlag,
    LucidePanelRightOpen,
  ],
  template: `
    <div cdkMenu class="action-menu" [attr.aria-label]="'Acciones de ' + task().title">
      @if (!selected() || !canEdit(task())) {
        <button cdkMenuItem (cdkMenuItemTriggered)="action.emit({ kind: 'open' })">
          <svg lucidePanelRightOpen></svg>Ver detalles
        </button>
      }
      @if (canEdit(task())) {
        <button cdkMenuItem (cdkMenuItemTriggered)="action.emit({ kind: 'edit' })">
          <svg lucidePencil></svg>Editar tarea
        </button>
        @if (task().status === 'PENDING') {
          <button cdkMenuItem (cdkMenuItemTriggered)="action.emit({ kind: 'complete' })">
            <svg lucideCheck></svg>Completar tarea
          </button>
        }
        <hr />
        <span class="px-3 py-1 text-xs font-medium text-muted">Prioridad</span>
        @for (level of priorities; track level) {
          <button
            cdkMenuItemRadio
            [cdkMenuItemChecked]="task().priority === level"
            (cdkMenuItemTriggered)="action.emit({ kind: 'priority', level })"
          >
            <svg lucideFlag [class.text-danger]="level === 'HIGH'"></svg>{{ labels[level] }}
            @if (task().priority === level) {
              <svg class="ml-auto" lucideCheck></svg>
            }
          </button>
        }
        <hr />
        <button cdkMenuItem class="danger" (cdkMenuItemTriggered)="action.emit({ kind: 'trash' })">
          <svg lucideTrash2></svg>Mover a la papelera
        </button>
      }
    </div>
  `,
})
export class TaskMenu {
  protected readonly canEdit = canEdit;
  task = input.required<Task>();
  selected = input(false);
  labels = priorities;
  priorities = levels;
  action = output<TaskAction>();
}
