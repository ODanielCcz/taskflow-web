import { BreakpointObserver } from '@angular/cdk/layout';
import { CdkMenuModule } from '@angular/cdk/menu';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  LucideCalendarDays,
  LucideCheck,
  LucideChevronRight,
  LucideFlag,
  LucidePanelRightOpen,
  LucidePencil,
  LucideTrash2,
} from '@lucide/angular';
import { daysFrom, shortDate } from '@shared/calendar';
import { LocalCalendar } from '@shared/local-calendar';
import { SubmenuAim } from '@shared/ui/atoms/submenu-aim';
import { canEdit } from '../../domain/assignment';
import { Priority, Task } from '../../domain/task';
import { levels, priorities } from '../priorities';

export type TaskAction =
  | { kind: 'open' | 'edit' | 'complete' | 'trash' }
  | { kind: 'priority'; level: Priority }
  | { kind: 'reschedule'; date: string };

@Component({
  selector: 'app-task-menu',
  imports: [
    CdkMenuModule,
    NgTemplateOutlet,
    SubmenuAim,
    LucideCalendarDays,
    LucideCheck,
    LucideChevronRight,
    LucidePencil,
    LucideTrash2,
    LucideFlag,
    LucidePanelRightOpen,
  ],
  templateUrl: './task-menu.html',
})
export class TaskMenu {
  readonly task = input.required<Task>();
  readonly selected = input(false);
  readonly action = output<TaskAction>();

  protected readonly canEdit = canEdit;
  protected readonly labels = priorities;
  protected readonly levels = levels;
  protected readonly dateMenu = { label: 'Cambiar fecha' };
  protected readonly priorityMenu = { label: 'Prioridad' };
  protected readonly shortDate = shortDate;
  protected readonly compact = toSignal(
    inject(BreakpointObserver).observe('(max-width: 639px), (hover: none), (pointer: coarse)'),
    { requireSync: true },
  );

  private readonly today = inject(LocalCalendar).today;
  protected readonly dates = computed(() => [
    { label: 'Hoy', date: this.today() },
    { label: 'Mañana', date: daysFrom(this.today(), 1) },
    { label: 'En una semana', date: daysFrom(this.today(), 7) },
  ]);
}
