import { Component, input, signal } from '@angular/core';

import { FormControl, ReactiveFormsModule } from '@angular/forms';

import { LucideEye, LucideEyeOff } from '@lucide/angular';

@Component({
  selector: 'app-password-field',

  imports: [ReactiveFormsModule, LucideEye, LucideEyeOff],

  template: `
    <label class="mb-2 block" [for]="fieldId()">{{ label() }}</label>

    <div class="relative">
      <input
        class="field pr-14"
        [id]="fieldId()"
        [formControl]="control()"
        [name]="fieldId()"
        [type]="visible() ? 'text' : 'password'"
        [autocomplete]="autocomplete()"
        [attr.aria-invalid]="invalid"
        [attr.aria-describedby]="invalid ? fieldId() + '-error' : null"
      />

      <button
        type="button"
        class="absolute right-0 top-0
               grid size-11 place-items-center"
        [attr.aria-controls]="fieldId()"
        [attr.aria-label]="(visible() ? 'Ocultar ' : 'Mostrar ') + label().toLowerCase()"
        (click)="visible.set(!visible())"
      >
        @if (visible()) {
          <svg lucideEyeOff aria-hidden="true"></svg>
        } @else {
          <svg lucideEye aria-hidden="true"></svg>
        }
      </button>
    </div>

    @if (invalid) {
      <p role="alert" class="mt-2 text-danger" [id]="fieldId() + '-error'">
        {{ errorText() }}
      </p>
    }
  `,
})
export class PasswordField {
  readonly label = input('Contraseña');
  readonly autocomplete = input('current-password');
  readonly fieldId = input.required<string>();

  readonly control = input.required<FormControl<string>>();

  readonly errorText = input('Escribe tu contraseña.');

  protected readonly visible = signal(false);

  protected get invalid() {
    return this.control().touched && this.control().invalid;
  }
}
