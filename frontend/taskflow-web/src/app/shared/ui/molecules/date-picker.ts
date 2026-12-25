import {
  Component,
  computed,
  Directive,
  ElementRef,
  inject,
  Injector,
  input,
  model,
  signal,
  viewChild,
  afterNextRender,
} from '@angular/core';
import {
  LucideCalendarDays,
  LucideChevronLeft,
  LucideChevronRight,
  LucideX,
} from '@lucide/angular';
import { LocalCalendar } from '../../local-calendar';
import {
  daysFrom,
  monthsFrom,
  monthCells,
  monthName,
  fullDate,
  localDay,
  weekOffset,
} from '../../calendar';

export const dateKeys =
  'Usa las flechas para moverte, Inicio y Fin para los extremos de la semana y Av Pág o Re Pág para cambiar de mes. Pulsa Intro para elegir.';

function validDate(value: string) {
  return value.length === 10 && value >= '0001-01-01' && value <= '9999-12-31';
}

export function calendarMonth(value: string, delta: number) {
  const next = monthsFrom(value, delta);
  return validDate(next) ? next : value;
}

// Both calendars have one tab stop. Moving the cursor never commits the date.
@Directive({
  selector: '[appDateNavigation]',
  host: { '(keydown)': 'navigate($event)' },
})
export class DateNavigation {
  readonly appDateNavigation = model.required<string>();
  private readonly calendar = inject(LocalCalendar);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  focusDay() {
    afterNextRender(
      () => {
        this.host.nativeElement
          .querySelector<HTMLButtonElement>('[data-date][tabindex="0"]')
          ?.focus();
      },
      { injector: this.injector },
    );
  }

  protected navigate(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
    const value = this.appDateNavigation();
    const offset = weekOffset(localDay(value), this.calendar.firstDayOfWeek());
    const moves: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowDown: 7,
      ArrowUp: -7,
      Home: -offset,
      End: 6 - offset,
    };
    const delta = moves[event.key];
    let next: string;
    if (typeof delta === 'number') next = daysFrom(value, delta);
    else if (event.key === 'PageUp' || event.key === 'PageDown')
      next = calendarMonth(value, (event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1));
    else return;
    event.preventDefault();
    if (validDate(next)) this.appDateNavigation.set(next);
    this.focusDay();
  }
}

@Component({
  selector: 'app-date-picker',
  imports: [DateNavigation, LucideCalendarDays, LucideChevronLeft, LucideChevronRight, LucideX],
  styleUrl: './date-picker.css',
  template: ` <input type="hidden" [name]="fieldName()" [value]="value()" />
    <button
      type="button"
      class="field trigger"
      (click)="open()"
      aria-haspopup="dialog"
      [attr.aria-label]="label() + ': ' + caption()"
    >
      <svg lucideCalendarDays></svg>{{ caption() }}
    </button>
    <dialog
      #picker
      aria-label="Elegir vencimiento"
      [attr.aria-description]="instructions"
      closedby="any"
    >
      <header>
        <strong>{{ label() }}</strong><button
          type="button"
          aria-label="Cerrar calendario"
          (click)="picker.close()"
        >
          <svg lucideX></svg>
        </button>
      </header>
      <div class="month">
        <button type="button" aria-label="Mes anterior" (click)="shift(-1)">
          <svg lucideChevronLeft></svg>
        </button>
        <b aria-live="polite">{{ month() }}</b>
        <button type="button" aria-label="Mes siguiente" (click)="shift(1)">
          <svg lucideChevronRight></svg>
        </button>
      </div>
      <div class="dates" [(appDateNavigation)]="cursor">
        @for (letter of calendar.weekDays(); track letter) {
          <small aria-hidden="true">{{ letter }}</small>
        }
        @for (cell of cells(); track cell.id) {
          <button
            type="button"
            (keydown.enter)="$event.preventDefault(); choose(cursor())"
            [style.grid-column-start]="cell.start"
            [attr.data-date]="cell.id"
            [attr.tabindex]="cursor() === cell.id ? 0 : -1"
            [attr.aria-label]="describe(cell.id)"
            [attr.aria-current]="cell.id === today() ? 'date' : null"
            [attr.aria-pressed]="value() === cell.id"
            (click)="choose(cell.id)"
          >
            {{ cell.n }}
          </button>
        }
      </div>
      <footer>
        <button type="button" (click)="choose(today())">Hoy</button>
        <button type="button" (click)="choose(tomorrow())">Mañana</button>
        <button type="button" (click)="choose('')">Sin fecha</button>
      </footer>
    </dialog>`,
})
export class DatePicker {
  fieldName = input.required<string>();
  label = input('Vencimiento');
  readonly value = model('');
  caption = computed(() => (this.value() ? fullDate(this.value()) : 'Sin fecha'));
  protected readonly instructions = dateKeys;
  private readonly navigation = viewChild.required(DateNavigation);
  private dialog = viewChild.required<ElementRef<HTMLDialogElement>>('picker');
  protected readonly calendar = inject(LocalCalendar);
  readonly today = this.calendar.today;
  tomorrow = computed(() => daysFrom(this.today(), 1));
  cursor = signal(this.today());
  cells = computed(() => monthCells(this.cursor(), this.calendar.firstDayOfWeek()));
  month = computed(() => monthName(this.cursor()));
  describe = fullDate;
  open() {
    this.cursor.set(this.value() || this.today());
    this.dialog().nativeElement.showModal();
    this.navigation().focusDay();
  }
  choose(value: string) {
    this.value.set(value);
    this.dialog().nativeElement.close();
  }
  shift(delta: number) {
    this.cursor.update((date) => calendarMonth(date, delta));
  }
}
