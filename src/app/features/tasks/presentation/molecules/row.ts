import { priorities } from '../priorities';
import { Component, input, output, TemplateRef } from '@angular/core';
import { MenuButton } from '@shared/ui/atoms/menu-button';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { Task } from '../../domain/task';
import { Label } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { TaskLabels } from './task-labels';
import { shortDate } from '@shared/calendar';

@Component({
  selector: 'app-row',
  imports: [CdkContextMenuTrigger, MenuButton, TaskLabels],
  template: ` @let t = task();
    <div
      [cdkContextMenuTriggerFor]="menu()"
      [cdkContextMenuDisabled]="trash() || busy()"
      class="entry"
      [class.active]="selected()"
    >
      @if (trash()) {
        @if (t.editable !== false) {
          <button class="text-mint" (click)="restore.emit()" [disabled]="busy()">Restaurar</button>
        }
        <span class="min-w-0 flex-1">{{ t.title }}</span>
      } @else {
        <input
          type="checkbox"
          class="check shrink-0"
          [attr.aria-label]="'Completar ' + t.title"
          [checked]="t.status === 'COMPLETED'"
          [disabled]="busy() || t.editable === false || t.status === 'COMPLETED'"
          (click)="$event.preventDefault(); complete.emit()"
        />
        <button class="flex-1 text-left py-3" [attr.aria-label]="t.title" (click)="pick.emit()">
          <span
            [class.line-through]="t.status === 'COMPLETED'"
            [class.text-muted]="t.status === 'COMPLETED'"
            >{{ t.title }}</span
          >
          @if (project() || t.tags.length) {
            <app-task-labels
              class="mt-1"
              [compact]="true"
              [tags]="t.tags"
              [project]="project()"
              [labels]="labels()"
            />
          }
        </button>
        @if (t.priority !== 'NORMAL') {
          <small [class.text-danger]="t.priority === 'HIGH'">{{ priorities[t.priority] }}</small>
        }
        <small>{{ label(t.dueDate) }}</small>
        @if (t.editable !== false) {
          <app-menu-button
            [panel]="menu()"
            [disabled]="busy()"
            [label]="'Acciones de ' + t.title"
          />
        }
      }
      @if (t.editable === false) {
        <small>Solo lectura</small>
      }
    </div>`,
})
export class Row {
  task = input.required<Task>();
  readonly project = input<Project>();
  readonly labels = input<readonly Label[]>([]);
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
