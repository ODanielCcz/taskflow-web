import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { LucideBell } from '@lucide/angular';
import { ModalDialog } from '@shared/ui/molecules/modal-dialog';
import { LocalCalendar } from '@shared/local-calendar';
import { Reminder } from '../../domain/reminder';

@Component({
  selector: 'app-reminder-inbox',
  imports: [LucideBell, ModalDialog],
  template: `
    <button
      class="icon"
      aria-haspopup="dialog"
      [attr.aria-label]="label()"
      title="Recordatorios"
      (click)="open.set(true); refresh.emit()"
    >
      <svg lucideBell aria-hidden="true"></svg>
      @if (count()) {
        <b>{{ count() }}</b>
      }
    </button>
    <span class="sr-only" role="status">
      @if (count()) {
        {{ label() }}
      }
    </span>
    @if (open()) {
      <app-modal-dialog title="Recordatorios" [busy]="busy()" (closed)="open.set(false)">
        <div class="stack">
          <p class="text-muted">Mis avisos · {{ calendar.timeZone() }}</p>
          <p role="status" aria-atomic="true" [class.sr-only]="items().length || error()">
            @if (items().length) {
              {{ items().length === 1 ? 'Queda 1 aviso.' : items().length + ' avisos.' }}
            } @else if (!error()) {
              {{
                loading()
                  ? 'Consultando avisos…'
                  : 'Abre una tarea pendiente para programar un recordatorio.'
              }}
            }
          </p>
          @if (error()) {
            <p role="alert">{{ error() }}</p>
            <button
              class="btn btn-secondary"
              (click)="resume.set(0); refresh.emit()"
              [disabled]="loading() || busy()"
            >
              Actualizar avisos
            </button>
          }
          @if (items().length) {
            <ul aria-label="Mis avisos">
              @for (item of items(); track item.id) {
                <li>
                  <div>
                    <strong>{{ item.title }}</strong>
                    <time
                      [id]="'reminder-' + item.id"
                      [attr.datetime]="item.remindAt"
                      [class.text-mint]="item.due"
                    >
                      {{ item.due ? 'Vencido' : 'Programado' }} ·
                      {{ calendar.instant(item.remindAt) }}
                    </time>
                    @if (item.emailStatus === 'SENT') {
                      <small>Correo enviado</small>
                    } @else if (item.emailStatus === 'CLAIMED') {
                      <small>Correo pendiente de confirmación</small>
                    } @else if (item.emailStatus === 'FAILED') {
                      <small>No se pudo confirmar el envío del correo.</small>
                    }
                  </div>
                  <button
                    #dismissButton
                    class="text-mint"
                    [attr.aria-describedby]="'reminder-' + item.id"
                    [attr.aria-label]="
                      (item.due ? 'Descartar aviso de ' : 'Cancelar aviso de ') + item.title
                    "
                    [disabled]="busy()"
                    (click)="resume.set($index); dismiss.emit(item)"
                  >
                    {{ item.due ? 'Descartar' : 'Cancelar' }}
                  </button>
                </li>
              }
            </ul>
          }
        </div>
      </app-modal-dialog>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-shrink: 0;
    }
    .icon {
      position: relative;
    }
    .icon svg {
      width: 1.35rem;
    }
    b {
      position: absolute;
      right: -0.25rem;
      top: -0.35rem;
      min-width: 1.18rem;
      border-radius: 999px;
      padding: 0.15rem 0.28rem;
      font-size: 0.75rem;
      line-height: 1;
      color: var(--color-ink);
      background: var(--color-mint);
    }
    li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.85rem 0;
      border-top: 1px solid var(--color-line);
    }
    li div {
      flex: 1 1 13rem;
      min-width: 0;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 0.3rem;
      font-size: 0.92rem;
    }
    li button {
      min-height: 2.75rem;
    }
  `,
})
export class ReminderInbox {
  protected readonly calendar = inject(LocalCalendar);
  protected readonly open = signal(false);
  protected readonly resume = signal<number | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('dismissButton');
  readonly items = input.required<readonly Reminder[]>();
  readonly count = input(0);
  readonly busy = input(false);
  readonly loading = input(false);
  readonly error = input('');
  readonly dismiss = output<Reminder>();
  readonly refresh = output<void>();
  protected readonly label = computed(() =>
    this.count() ? 'Recordatorios, ' + this.count() + ' por revisar' : 'Recordatorios',
  );

  constructor() {
    afterRenderEffect(() => {
      const index = this.resume();
      if (index === null || this.busy() || this.loading()) return;
      this.resume.set(null);
      if (!this.open() || document.activeElement !== document.body) return;
      const buttons = this.buttons();
      const next = buttons[Math.min(index, buttons.length - 1)]?.nativeElement;
      (
        next ?? this.host.nativeElement.querySelector<HTMLButtonElement>('dialog button:enabled')
      )?.focus();
    });
  }
}
