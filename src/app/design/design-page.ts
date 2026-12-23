import { Component, inject } from '@angular/core';

import { Ui } from '../core/ui';

import { FormControl, Validators } from '@angular/forms';

import { RouterLink } from '@angular/router';

import { PasswordField } from '../shared/molecules/password-field';
import { Workspace } from '../shared/templates/workspace';

@Component({
  selector: 'app-design-page',

  imports: [Workspace, PasswordField, RouterLink],

  template: `
    <app-workspace>
      <div
        class="flex flex-wrap items-center
               justify-between gap-4"
      >
        <h1 class="text-3xl font-bold">Componentes</h1>

        <button type="button" class="btn btn-secondary" (click)="changeTheme()">
          {{ light() ? 'Usar modo oscuro' : 'Usar modo claro' }}
        </button>
      </div>

      <section class="mt-8 grid gap-5" aria-label="Muestras">
        <div class="flex items-center gap-3">
          <span class="badge"> Trabajo </span>

          <label class="flex items-center gap-2">
            <input class="check" type="checkbox" />

            Revisar la API
          </label>
        </div>

        <hr />

        <p class="text-muted">Prueba visual. Usa datos ficticios.</p>

        <label>
          Correo electrónico

          <input type="email" class="field mt-2" placeholder="ana@example.org" />
        </label>

        <app-password-field fieldId="demo" [control]="password" />

        <div class="flex flex-wrap gap-3">
          <button class="btn" type="button" (click)="password.markAsTouched()">Validar</button>

          <button class="btn" type="button" disabled>
            <span class="spinner" aria-hidden="true"></span>

            Guardando
          </button>
        </div>

        <a class="text-mint underline" routerLink="/diseno/hoy"> Volver a Hoy </a>
      </section>
    </app-workspace>
  `,
})
export class DesignPage {
  private readonly ui = inject(Ui);

  protected readonly light = this.ui.light;

  protected readonly password = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });

  protected changeTheme() {
    this.ui.theme();
  }
}
