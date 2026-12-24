import { Component, computed, inject, input, model, output } from '@angular/core';
import { CdkDropList } from '@angular/cdk/drag-drop';
import { Task } from '../../domain/task';
import { LocalCalendar } from '@shared/local-calendar';
import { fullDate, monthCells, monthName, monthsFrom } from '@shared/calendar';

@Component({
  selector: 'app-task-calendar',
  host: { class: 'stack' },
  imports: [CdkDropList],
  styleUrl: './task-calendar.css',
  template: `
    <div class="flex items-center justify-between">
      <button class="icon" aria-label="Mes anterior" (click)="shift(-1)">‹</button>
      <span aria-live="polite">{{ month() }}</span>
      <button class="icon" aria-label="Mes siguiente" (click)="shift(1)">›</button>
    </div>
    <div class="calendar">
      @for (letter of calendar.weekDays(); track letter) {
        <small aria-hidden="true">{{ letter }}</small>
      }
      @for (cell of days(); track cell.id) {
        <button
          cdkDropList
          cdkDropListSortingDisabled
          (cdkDropListDropped)="
            $event.isPointerOverContainer &&
              reschedule.emit({ task: $event.item.data, date: cell.id })
          "
          [attr.data-date]="cell.id"
          [style.grid-column-start]="cell.start"
          [class.active]="day() === cell.id"
          [attr.aria-label]="cell.label"
          [attr.aria-pressed]="day() === cell.id"
          [attr.aria-current]="today() === cell.id ? 'date' : null"
          (click)="day.set(cell.id)"
        >
          {{ cell.n }}
          @if (cell.count) {
            <b class="text-mint">·{{ cell.count }}</b>
          }
        </button>
      }
    </div>
  `,
})
export class TaskCalendar {
  protected readonly calendar = inject(LocalCalendar);
  readonly reschedule = output<{ task: Task; date: string }>();
  readonly day = model.required<string>();
  readonly today = input.required<string>();
  readonly counts = input.required<Record<string, number>>();
  protected readonly month = computed(() => monthName(this.day()));
  protected readonly days = computed(() =>
    monthCells(this.day(), this.calendar.firstDayOfWeek()).map((cell) => {
      const count = this.counts()[cell.id] ?? 0;
      const label = fullDate(cell.id) + ', ' + count + (count === 1 ? ' tarea' : ' tareas');
      return { ...cell, count, label };
    }),
  );
  protected shift(delta: number) {
    this.day.set(monthsFrom(this.day().slice(0, 8) + '01', delta));
  }
}
