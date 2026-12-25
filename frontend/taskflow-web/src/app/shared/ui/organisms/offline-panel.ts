import { Component, inject, linkedSignal } from '@angular/core';
import { OfflineDrafts } from '@core/offline';
import { LiveUpdates } from '@core/live';

@Component({
  selector: 'app-offline-panel',
  template: `
    @if (!drafts.online() || drafts.pending().length || drafts.error() || title()) {
      <section aria-label="Sincronización" class="shadow-xl">
        <details>
          <summary aria-live="polite">
            {{
              drafts.online()
                ? drafts.syncing()
                  ? 'Sincronizando…'
                  : title()
                    ? 'Borrador sin guardar'
                    : 'Sincronización pendiente'
                : 'Sin conexión'
            }}
            @if (drafts.pending().length) {
              · {{ drafts.pending().length }}
            }
          </summary>
          @if (drafts.profile()) {
            @if (!drafts.online() || title()) {
              <form class="stack" (submit)="$event.preventDefault(); capture()">
                <label
                  >Nuevo borrador
                  <input
                    #field
                    class="field"
                    required
                    maxlength="150"
                    autocomplete="off"
                    [value]="title()"
                    (input)="title.set(field.value)"
                  />
                </label>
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
            <p class="text-muted">
              Los títulos se guardan en este dispositivo. Al volver la conexión se crearán tareas
              personales sin fecha. Al salir de la cuenta se eliminarán los borradores pendientes.
            </p>
            @for (item of drafts.pending(); track item.id) {
              <div class="flex justify-between items-center gap-3">
                <span>{{ item.title }}</span>
                <button
                  class="text-danger"
                  [disabled]="drafts.syncing()"
                  [attr.aria-label]="'Descartar ' + item.title"
                  (click)="drafts.discard(item.id)"
                >
                  Descartar
                </button>
              </div>
            }
            @if (drafts.error()) {
              <p role="alert">{{ drafts.error() }}</p>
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
        <details>
          <summary aria-live="polite">Reconectando cambios…</summary>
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
      inset: auto 1rem 1rem auto;
      z-index: 15;
      background: var(--color-panel);
      border: 1px solid var(--color-control);
      border-radius: 0.75rem;
      padding: 0.75rem 1rem;
      max-height: calc(100dvh - 2rem);
      max-width: min(23rem, 100vw - 2rem);
      overflow: auto;
      overflow-wrap: anywhere;
    }
    details > * {
      margin-top: 0.75rem;
    }
    summary {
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
  protected readonly title = linkedSignal({
    source: () => this.drafts.profile()?.id,
    computation: () => '',
  });
  protected capture() {
    if (this.drafts.capture(this.title())) this.title.set('');
  }
}
