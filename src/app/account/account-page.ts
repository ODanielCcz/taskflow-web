import { LoadingState } from '../shared/molecules/loading-state';
import { Component, inject, OnInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Shell } from '../shared/templates/shell';
import { Account } from './account';

@Component({
  selector: 'app-account-page',
  imports: [LoadingState, Shell, DatePipe],
  providers: [Account],
  template: ` <app-shell [searchable]="false"
    ><section class="content max-w-xl mx-auto">
      <h1>Mi cuenta</h1>
      @if (a.settings(); as settings) {
        <p>{{ settings.email }} · {{ settings.role }}</p>
        @if (!settings.verified) {
          <button class="btn btn-secondary" (click)="a.verify()">Verificar correo</button>
        }
        <form
          class="stack"
          (submit)="
            $event.preventDefault(); a.rename(name.value, current.value); current.value = ''
          "
        >
          <label>Nombre<input class="field" required #name [value]="a.profile()?.name" /></label>
          <label
            >Contraseña actual<input
              class="field"
              type="password"
              required
              autocomplete="current-password"
              #current
          /></label>
          <button class="btn" [disabled]="a.busy()">Guardar nombre</button>
        </form>
        <details>
          <summary>Cambiar contraseña</summary>
          <form
            class="stack"
            (submit)="
              $event.preventDefault(); a.change(old.value, next.value); old.value = next.value = ''
            "
          >
            <label
              >Contraseña actual<input
                class="field"
                type="password"
                autocomplete="current-password"
                required
                #old
            /></label>
            <label
              >Nueva contraseña<input
                class="field"
                type="password"
                autocomplete="new-password"
                required
                #next
            /></label>
            <button class="btn" [disabled]="a.busy()">Actualizar contraseña</button>
          </form>
        </details>
        <h2>Sesiones</h2>
        @for (d of a.devices(); track d.id) {
          <div class="flex justify-between">
            Expira {{ d.expiresAt | date: 'dd/MM/yyyy HH:mm'
            }}<button class="text-mint" (click)="a.revoke(d.id)">Revocar</button>
          </div>
        }
        <button class="btn btn-secondary" (click)="a.revoke()">Cerrar todas las sesiones</button>
        <details>
          <summary class="text-danger">Eliminar cuenta</summary>
          <form
            class="stack"
            (submit)="$event.preventDefault(); erase(pass.value); pass.value = ''"
          >
            <label
              >Contraseña actual<input
                class="field"
                type="password"
                autocomplete="current-password"
                required
                #pass
            /></label>
            <button class="text-danger">Eliminar definitivamente</button>
          </form>
        </details>
      } @else if (!a.busy()) {
        <button class="btn" (click)="a.load()">Reintentar</button>
      } @else {
        <app-loading-state kind="form" label="Cargando cuenta…" />
      }</section
  ></app-shell>`,
})
export class AccountPage implements OnInit {
  a = inject(Account);
  ngOnInit() {
    void this.a.load();
  }
  erase(pass: string) {
    if (confirm('¿Eliminar definitivamente tu cuenta y sus datos?')) void this.a.delete(pass);
  }
}
