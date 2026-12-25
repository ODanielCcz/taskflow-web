import {
  Component,
  computed,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { OfflineDrafts } from '@core/offline';
import { LiveUpdates } from '@core/live';

@Component({
  selector: 'app-offline-panel',
  template: `
    <span class="sr-only" aria-live="polite" aria-atomic="true">{{ announcement() }}</span>
    @if (visible()) {
      <section aria-label="Sincronización" class="shadow-xl">
        <details
          #panel
          tabindex="-1"
          (keydown.escape)="close($event, panel, toggle)"
          (focusout)="leave(panel, $event.relatedTarget)"
        >
          <summary #toggle>
            {{ status() }}
            @if (drafts.pending().length) {
              · {{ drafts.pending().length }}
            }
          </summary>
          @if (drafts.profile()) {
            @if (!drafts.online() || title()) {
              <form class="stack" novalidate (submit)="$event.preventDefault(); capture(field)">
                <label
                  >Nuevo borrador
                  <input
                    #field
                    class="field"
                    required
                    maxlength="150"
                    autocomplete="off"
                    [value]="title()"
                    [attr.aria-invalid]="invalid()"
                    [attr.aria-describedby]="invalid() ? 'draft-error' : 'draft-help'"
                    (input)="title.set(field.value); invalid.set(false)"
                  />
                </label>
                @if (invalid()) {
                  <p role="alert" class="text-danger" id="draft-error">
                    Escribe un título de entre 1 y 150 caracteres.
                  </p>
                }
                <button class="btn">
                  {{ drafts.online() ? 'Guardar y sincronizar' : 'Guardar sin conexión' }}
                </button>
                @if (drafts.online()) {
                  <button type="button" class="btn btn-secondary" (click)="title.set('')">
                    Cancelar
                  </button>
                }
              </form>
            }
            <p class="text-muted" id="draft-help">
              Los títulos se guardan en este dispositivo. Al volver la conexión se crearán tareas
              personales sin fecha. Al salir de la cuenta se eliminarán los borradores pendientes.
            </p>
            @if (drafts.pending().length) {
              <ul aria-label="Borradores pendientes">
                @for (item of drafts.pending(); track item.id) {
                  <li class="flex justify-between items-center gap-3">
                    <span class="min-w-0">{{ item.title }}</span>
                    <button
                      class="text-danger min-h-11 shrink-0 px-1"
                      [disabled]="drafts.syncing()"
                      [attr.aria-label]="'Descartar ' + item.title"
                      (click)="discard(item.id, toggle)"
                    >
                      Descartar
                    </button>
                  </li>
                }
              </ul>
            }
            @if (drafts.error()) {
              <p role="alert" class="text-danger">{{ drafts.error() }}</p>
            }
            @if (drafts.online() && !drafts.syncing() && drafts.pending().length) {
              <button class="btn" (click)="drafts.sync()">Reintentar sincronización</button>
            }
          } @else {
            <p>Necesitas conexión para iniciar sesión.</p>
          }
        </details>
      </section>
    } @else if (live.delayed()) {
      <section aria-label="Actualizaciones en tiempo real" class="shadow-xl">
        <details
          #panel
          tabindex="-1"
          (keydown.escape)="close($event, panel, toggle)"
          (focusout)="leave(panel, $event.relatedTarget)"
        >
          <summary #toggle>Reconectando cambios…</summary>
          <p class="text-muted">
            Puedes seguir trabajando. Mientras se recupera la conexión, consultaremos los cambios
            cada 30 segundos si esta pestaña está visible.
          </p>
          <button type="button" class="btn btn-secondary" (click)="live.refresh()">
            Actualizar ahora
          </button>
        </details>
      </section>
    }
  `,
  styles: `
    section {
      position: fixed;
      inset: auto 1rem max(1rem, env(safe-area-inset-bottom)) auto;
      z-index: 15;
      background: var(--color-panel);
      border: 1px solid var(--color-control);
      border-radius: 0.75rem;
      padding: 0.35rem 1rem;
      max-height: calc(100dvh - 2rem - env(safe-area-inset-bottom));
      max-width: min(23rem, 100vw - 2rem);
      overflow: auto;
      overscroll-behavior: contain;
      overflow-wrap: anywhere;
    }
    details > :not(summary) {
      margin-block: 0.75rem;
    }
    summary {
      min-height: 44px;
      margin: 0;
      font-weight: 600;
    }
    p {
      font-size: 0.9rem;
    }
  `,
})
export class OfflinePanel {
  protected readonly drafts = inject(OfflineDrafts);
  protected readonly live = inject(LiveUpdates);
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  protected readonly invalid = signal(false);
  protected readonly title = linkedSignal({
    source: () => this.drafts.profile()?.id,
    computation: () => '',
  });
  protected readonly visible = computed(
    () =>
      !this.drafts.online() ||
      !!this.drafts.pending().length ||
      !!this.drafts.error() ||
      !!this.title(),
  );
  protected readonly status = computed(() => {
    if (!this.drafts.online()) return 'Sin conexión';
    if (this.drafts.syncing()) return 'Sincronizando…';
    return this.title() ? 'Borrador sin guardar' : 'Sincronización pendiente';
  });
  protected readonly announcement = computed(() => {
    if (!this.visible()) return this.live.delayed() ? 'Reconectando cambios…' : '';
    const count = this.drafts.pending().length;
    return this.status() + (count ? '. Borradores pendientes, ' + count : '');
  });

  protected close(event: Event, panel: HTMLDetailsElement, toggle: HTMLElement) {
    if (!panel.open) return;
    event.stopPropagation();
    panel.open = false;
    toggle.focus();
  }

  protected leave(panel: HTMLDetailsElement, next: EventTarget | null) {
    if (next instanceof Node && !panel.contains(next)) panel.open = false;
  }

  protected capture(field: HTMLInputElement) {
    this.invalid.set(!this.title().trim());
    if (!this.invalid() && this.drafts.capture(this.title())) this.title.set('');
    field.focus();
  }

  protected discard(id: string, toggle: HTMLElement) {
    this.drafts.discard(id);
    (this.field()?.nativeElement ?? toggle).focus();
  }
}
