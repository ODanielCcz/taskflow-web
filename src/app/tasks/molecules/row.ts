import { Component, input, output, TemplateRef } from '@angular/core';
import { MenuButton } from '../../shared/atoms/menu-button';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { priorities, Task } from '../application/tasks';
import { label } from '../pages/presentation';

@Component({
  selector: 'app-row',
  imports: [CdkContextMenuTrigger, MenuButton],
  template: ` @let t = task();
    <div
      [cdkContextMenuTriggerFor]="menu()"
      [cdkContextMenuDisabled]="trash() || busy()"
      class="entry"
      [class.active]="selected()"
    >
      @if (trash()) {
        <button class="text-mint" (click)="restore.emit()" [disabled]="busy()">Restaurar</button
        ><span>{{ t.title }}</span>
      } @else {
        <input
          type="checkbox"
          class="check shrink-0"
          [attr.aria-label]="'Completar ' + t.title"
          [checked]="t.status === 'COMPLETED'"
          [disabled]="busy() || t.status === 'COMPLETED'"
          (click)="$event.preventDefault(); complete.emit()"
        />
        <button
          class="flex-1 text-left py-3"
          [class.line-through]="t.status === 'COMPLETED'"
          (click)="pick.emit()"
        >
          {{ t.title }}
        </button>
        @if (t.priority !== 'NORMAL') {
          <small [class.text-danger]="t.priority === 'HIGH'">{{ priorities[t.priority] }}</small>
        }
        <small>{{ label(t.dueDate) }}</small><app-menu-button
          [panel]="menu()"
          [disabled]="busy()"
          [label]="'Acciones de ' + t.title"
        />
      }
    </div>`,
})
export class Row {
  task = input.required<Task>();
  menu = input.required<TemplateRef<unknown>>();
  selected = input(false);
  trash = input(false);
  busy = input(false);
  pick = output<void>();
  complete = output<void>();
  restore = output<void>();
  label = label;
  priorities = priorities;
}
