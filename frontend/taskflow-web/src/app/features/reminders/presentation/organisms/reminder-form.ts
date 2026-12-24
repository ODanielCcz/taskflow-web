import { Component, computed, inject, input, output } from '@angular/core';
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
      <form
        (submit)="
          $event.preventDefault();
          schedule.emit({ localTime: when.value, timeZone: calendar.timeZone() })
        "
      >
        <label
          >Fecha y hora del aviso
          <input
            #when
            class="field"
            type="datetime-local"
            [value]="initial()"
            required
            [disabled]="busy()"
            max="9999-12-31T23:59"
          />
        </label>
        <small>{{ calendar.timeZone() }} · Solo tú verás este aviso.</small>
        @if (!inApp() && !email()) {
          <small
            >Los canales están desactivados. Puedes consultar tu bandeja o
            <a class="text-mint" routerLink="/cuenta">configurar los avisos</a>.</small
          >
        } @else if (email()) {
          <small>El correo se envía únicamente a una dirección verificada.</small>
        }
        @if (error()) {
          <p role="alert">{{ error() }}</p>
        }
        <div class="flex flex-wrap items-center gap-3">
          <button class="btn btn-secondary" [disabled]="busy()">
            {{ reminder() ? 'Reprogramar' : 'Programar aviso' }}
          </button>
          @if (reminder(); as current) {
            <button
              type="button"
              class="text-mint"
              [disabled]="busy()"
              (click)="dismiss.emit(current)"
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
  protected readonly initial = computed(() => {
    const at = this.reminder()?.remindAt;
    if (at) return this.calendar.dateTimeInput(at);
    const date = this.dueDate();
    return date && date > this.calendar.today() ? date + 'T09:00' : '';
  });
}
