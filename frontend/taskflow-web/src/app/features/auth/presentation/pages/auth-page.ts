import { Component, computed, inject, input, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LucideMoon, LucideSun } from '@lucide/angular';
import { message, Ui } from '@core/ui';
import { Brand } from '@shared/ui/atoms/brand';
import { PasswordField } from '@shared/ui/molecules/password-field';
import { passwordControl, passwordHint } from '@shared/password';
import { accessProviders } from '../../providers';
import { Mode } from '../../application/access-modes';
import { screens } from '../screens';
import { Access } from '../../state/access';

@Component({
  selector: 'app-auth-page',
  imports: [Brand, RouterLink, ReactiveFormsModule, PasswordField, LucideSun, LucideMoon],
  providers: accessProviders,
  templateUrl: './auth-page.html',
  styleUrl: './auth-page.css',
})
export class AuthPage {
  readonly mode = input.required<Mode>();
  private readonly builder = inject(NonNullableFormBuilder);
  private readonly access = inject(Access);
  protected readonly ui = inject(Ui);
  protected readonly screen = computed(() => screens[this.mode()]);
  protected readonly passwordHint = passwordHint;
  protected readonly form = computed(() => {
    const mode = this.mode();
    const password = passwordControl(mode === 'login' ? 'current' : 'new');
    if (mode === 'recuperar' || mode === 'verificar') password.disable();
    return this.builder.group({ name: '', email: '', code: '', password });
  });
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async submit() {
    if (this.busy()) return;
    const form = this.form();
    this.error.set('');
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    try {
      await this.access.submit(this.mode(), form.getRawValue());
    } catch (e) {
      this.error.set(message(e));
    } finally {
      this.busy.set(false);
    }
  }
}
