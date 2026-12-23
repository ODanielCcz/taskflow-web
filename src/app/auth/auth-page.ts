import { Component, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormControl, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { LucideMoon, LucideSun } from '@lucide/angular';
import { PasswordField } from '../shared/molecules/password-field';
import { Brand } from '../shared/atoms/brand';
import { Access, headings, Mode } from './access';
import { message, Ui } from '../core/ui';

@Component({
  selector: 'app-auth-page',
  imports: [
    Brand,
    RouterLink,
    FormsModule,
    ReactiveFormsModule,
    PasswordField,

    LucideSun,
    LucideMoon,
  ],
  templateUrl: './auth-page.html',
  styleUrl: './auth-page.css',
})
export class AuthPage {
  readonly mode = input.required<Mode>();
  protected access = inject(Access);
  protected ui = inject(Ui);
  protected titles = headings;
  protected email = '';
  protected name = '';
  protected code = '';
  protected password = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required],
  });
  protected busy = signal(false);
  protected error = signal('');
  async submit() {
    if (this.busy()) return;
    if (!['recuperar', 'verificar'].includes(this.mode()) && this.password.invalid) {
      this.password.markAsTouched();
      return;
    }
    this.error.set('');
    this.busy.set(true);
    try {
      await this.access.submit(
        this.mode(),
        this.email.trim(),
        this.password.value,
        this.name.trim(),
        this.code.trim(),
      );
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
