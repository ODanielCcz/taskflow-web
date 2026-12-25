import { Component, computed, inject, input, linkedSignal, model, output } from '@angular/core';
import { CdkDropList } from '@angular/cdk/drag-drop';
import { Task } from '../../domain/task';
import { LocalCalendar } from '@shared/local-calendar';
import { fullDate, monthCells, monthName } from '@shared/calendar';
import { calendarMonth, dateKeys, DateNavigation } from '@shared/ui/molecules/date-picker';

@Component({
  selector: 'app-task-calendar',
  host: { class: 'stack' },
  imports: [CdkDropList, DateNavigation],
  styleUrl: './task-calendar.css',
  template: `
    <div class="flex items-center justify-between">
      <button class="icon" aria-label="Mes anterior" (click)="shift(-1)">‹</button>
      <span aria-live="polite">{{ month() }}</span>
      <button class="icon" aria-label="Mes siguiente" (click)="shift(1)">›</button>
    </div>
    <div
      class="calendar"
      role="group"
      [attr.aria-label]="month()"
      [attr.aria-description]="instructions"
      [(appDateNavigation)]="cursor"
    >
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
          [attr.tabindex]="cursor() === cell.id ? 0 : -1"
          [style.grid-column-start]="cell.start"
          [class.active]="day() === cell.id"
          [attr.aria-label]="cell.label"
          [attr.aria-pressed]="day() === cell.id"
          [attr.aria-current]="today() === cell.id ? 'date' : null"
          (keydown.enter)="$event.preventDefault(); choose(cursor())"
          (click)="choose(cell.id)"
        >
          {{ cell.n }}
          @if (cell.count) {
            <b class="text-mint" aria-hidden="true" [attr.data-count]="cell.count"></b>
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
  protected readonly instructions = dateKeys;
  protected readonly cursor = linkedSignal(() => this.day());
  protected readonly month = computed(() => monthName(this.cursor()));
  protected readonly days = computed(() =>
    monthCells(this.cursor(), this.calendar.firstDayOfWeek()).map((cell) => {
      const loaded = this.day().slice(0, 7) === cell.id.slice(0, 7);
      const count = loaded ? (this.counts()[cell.id] ?? 0) : undefined;
      const label =
        fullDate(cell.id) + (loaded ? ', ' + count + (count === 1 ? ' tarea' : ' tareas') : '');
      return { ...cell, count, label };
    }),
  );
  protected choose(value: string) {
    this.cursor.set(value);
    this.day.set(value);
  }
  protected shift(delta: number) {
    this.choose(calendarMonth(this.cursor().slice(0, 8) + '01', delta));
  }
}
