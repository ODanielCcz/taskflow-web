import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { LocalCalendar } from '@shared/local-calendar';
import { Reminder, Schedule } from '../../domain/reminder';

@Component({
  selector: 'app-reminder-form',
  imports: [RouterLink],
  template: `
    <section aria-label="Mi recordatorio">
      <h3>Mi recordatorio</h3>
      @if (reminder(); as current) {
        <p [class.text-mint]="current.due">
          {{ current.due ? 'Aviso vencido' : 'Programado' }} ·
          {{ calendar.instant(current.remindAt) }}
        </p>
      }
      <form (submit)="$event.preventDefault(); save(when.value)">
        <label
          >Fecha y hora del aviso
          <input
            #when
            class="field"
            type="datetime-local"
            [attr.aria-describedby]="error() ? 'reminder-help reminder-error' : 'reminder-help'"
            [value]="initial()"
            required
            [disabled]="busy()"
            max="9999-12-31T23:59"
          />
        </label>
        <small id="reminder-help">{{ calendar.timeZone() }} · Solo tú verás este aviso.</small>
        @if (!inApp() && !email()) {
          <small
            >Los canales están desactivados. Puedes consultar tu bandeja o
            <a class="text-mint underline" routerLink="/cuenta">configurar los avisos</a>.</small
          >
        } @else if (email()) {
          <small>El correo se envía únicamente a una dirección verificada.</small>
        }
        @if (error()) {
          <p id="reminder-error" role="alert">{{ error() }}</p>
        }
        <div class="flex flex-wrap items-center gap-3">
          <button #submitButton class="btn btn-secondary" [disabled]="busy()">
            {{ reminder() ? 'Reprogramar' : 'Programar aviso' }}
          </button>
          @if (reminder(); as current) {
            <button
              type="button"
              class="text-mint min-h-11"
              [disabled]="busy()"
              (click)="resume.set(true); dismiss.emit(current)"
            >
              {{ current.due ? 'Descartar aviso' : 'Cancelar aviso' }}
            </button>
          }
        </div>
      </form>
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin-top: 1.25rem;
    }
    section {
      padding-top: 1rem;
      border-top: 1px solid var(--color-line);
    }
    section,
    form,
    label {
      display: grid;
      gap: 0.55rem;
      min-width: 0;
    }
    input {
      min-width: 0;
      max-width: 100%;
    }
    small {
      overflow-wrap: anywhere;
    }
  `,
})
export class ReminderForm {
  protected readonly calendar = inject(LocalCalendar);
  readonly dueDate = input.required<string | null>();
  readonly reminder = input<Reminder>();
  readonly inApp = input(true);
  readonly email = input(false);
  readonly busy = input(false);
  readonly error = input('');
  readonly schedule = output<Schedule>();
  readonly dismiss = output<Reminder>();
  protected readonly resume = signal(false);
  private readonly dateField = viewChild.required<ElementRef<HTMLInputElement>>('when');
  private readonly submitButton = viewChild.required<ElementRef<HTMLButtonElement>>('submitButton');

  constructor() {
    afterRenderEffect(() => {
      if (!this.resume() || this.busy()) return;
      this.resume.set(false);
      if (document.activeElement !== document.body) return;
      (this.error() ? this.dateField() : this.submitButton()).nativeElement.focus();
    });
  }

  protected save(localTime: string) {
    if (this.busy()) return;
    this.resume.set(true);
    this.schedule.emit({ localTime, timeZone: this.calendar.timeZone() });
  }

  protected readonly initial = computed(() => {
    const at = this.reminder()?.remindAt;
    if (at) return this.calendar.dateTimeInput(at);
    const date = this.dueDate();
    return date && date > this.calendar.today() ? date + 'T09:00' : '';
  });
}
