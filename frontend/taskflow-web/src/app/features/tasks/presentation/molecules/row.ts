import { canEdit } from '../../domain/assignment';
import { priorities } from '../priorities';
import { Component, input, output, TemplateRef } from '@angular/core';
import { MenuButton } from '@shared/ui/atoms/menu-button';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { Task } from '../../domain/task';
import type { LabelIndex } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { TaskTrigger } from './task-trigger';
import { shortDate } from '@shared/calendar';

@Component({
  selector: 'app-row',
  imports: [CdkContextMenuTrigger, MenuButton, TaskTrigger],
  template: ` @let t = task();
    <div
      [cdkContextMenuTriggerFor]="menu()"
      [cdkContextMenuDisabled]="trash() || busy()"
      class="entry"
      [class.active]="selected()"
    >
      @if (trash()) {
        @if (canEdit(t)) {
          <button
            class="text-mint min-h-11"
            [attr.data-task-id]="t.id"
            [attr.aria-description]="t.title"
            (click)="restore.emit()"
            [disabled]="busy()"
          >
            Restaurar
          </button>
        }
        <span class="min-w-0 flex-1">{{ t.title }}</span>
      } @else {
        <input
          type="checkbox"
          class="check shrink-0"
          [attr.aria-label]="'Completar ' + t.title"
          [checked]="t.status === 'COMPLETED'"
          [disabled]="busy() || !canEdit(t) || t.status === 'COMPLETED'"
          (click)="$event.preventDefault(); complete.emit()"
        />
        <app-task-trigger
          [task]="t"
          [selected]="selected()"
          [project]="project()"
          [labels]="labels()"
          (pick)="pick.emit()"
        />
        @if (t.priority !== 'NORMAL') {
          <small [class.text-danger]="t.priority === 'HIGH'">{{ priorities[t.priority] }}</small>
        }
        <small>{{ label(t.dueDate) }}</small>
        @if (canEdit(t)) {
          <app-menu-button
            [panel]="menu()"
            [disabled]="busy()"
            [label]="'Acciones de ' + t.title"
          />
        }
      }
      @if (!canEdit(t)) {
        <small>Solo lectura</small>
      }
    </div>`,
  styles: `
    .entry.active {
      border-inline-start-width: 4px;
    }
  `,
})
export class Row {
  protected readonly canEdit = canEdit;
  task = input.required<Task>();
  readonly project = input<Project>();
  readonly labels = input.required<LabelIndex>();
  menu = input.required<TemplateRef<unknown>>();
  selected = input(false);
  trash = input(false);
  busy = input(false);
  pick = output<void>();
  complete = output<void>();
  restore = output<void>();
  label = shortDate;
  priorities = priorities;
}
