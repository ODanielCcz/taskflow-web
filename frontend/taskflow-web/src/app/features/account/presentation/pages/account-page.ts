import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChildren,
} from '@angular/core';
import { Preferences, PreferenceValues } from '@core/preferences';
import { injectSessionCheck } from '@core/session';
import { Ui } from '@core/ui';
import { LocalCalendar } from '@shared/local-calendar';
import { PreferenceForm } from '../organisms/preference-form';
import { LoadingState } from '@shared/ui/molecules/loading-state';
import { PasswordField } from '@shared/ui/molecules/password-field';
import { passwordControl, passwordHint } from '@shared/password';
import { Shell } from '@shared/ui/templates/shell';
import { accountProviders } from '../../providers';
import { AccountStore } from '../../state/account-store';

@Component({
  selector: 'app-account-page',
  imports: [LoadingState, Shell, PreferenceForm, PasswordField],
  providers: accountProviders,
  templateUrl: './account-page.html',
})
export class AccountPage implements OnInit {
  protected readonly account = inject(AccountStore);
  protected readonly preferences = inject(Preferences);
  protected readonly calendar = inject(LocalCalendar);
  protected readonly saveFailed = signal(false);
  protected readonly invalidName = signal(false);
  private readonly injector = inject(Injector);
  private readonly revokeButtons = viewChildren<ElementRef<HTMLButtonElement>>('revokeButton');
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  protected readonly confirmName = passwordControl('current');
  protected readonly current = passwordControl('current');
  protected readonly replacement = passwordControl('new');
  protected readonly confirmDeletion = passwordControl('current');
  protected readonly passwordHint = passwordHint;

  ngOnInit() {
    void this.account.load();
  }

  protected async savePreferences(values: PreferenceValues) {
    this.saveFailed.set(false);
    const saved = await this.preferences.save(values);
    if (!this.active()) return;
    this.saveFailed.set(!saved);
    if (saved) this.ui.toast('Preferencias guardadas');
  }

  private focusInvalid(form: HTMLFormElement) {
    afterNextRender(
      () => form.querySelector<HTMLInputElement>('input[aria-invalid=true]')?.focus(),
      {
        injector: this.injector,
      },
    );
  }

  protected async revoke(id: string, index: number, heading: HTMLElement) {
    if (this.account.busy()) return;
    await this.account.revoke(id);
    if (!this.active()) return;
    if (!this.account.error('sessions')) this.ui.toast('Sesión revocada');
    afterNextRender(
      () => {
        const active = heading.ownerDocument.activeElement;
        if (active !== heading.ownerDocument.body) return;
        const buttons = this.revokeButtons();
        const target = buttons[index] ?? buttons.at(-1);
        (target?.nativeElement ?? heading).focus();
      },
      { injector: this.injector },
    );
  }

  protected rename(form: HTMLFormElement, name: string) {
    if (this.account.busy()) return;
    this.invalidName.set(!name.trim());
    this.confirmName.markAsTouched();
    if (this.invalidName() || this.confirmName.invalid) return this.focusInvalid(form);
    void this.account.rename(name.trim(), this.confirmName.value);
    this.confirmName.reset();
  }

  protected change(form: HTMLFormElement) {
    if (this.account.busy()) return;
    this.current.markAsTouched();
    this.replacement.markAsTouched();
    if (this.current.invalid || this.replacement.invalid) return this.focusInvalid(form);
    void this.account.change(this.current.value, this.replacement.value);
    this.current.reset();
    this.replacement.reset();
  }

  protected erase(form: HTMLFormElement) {
    if (this.account.busy()) return;
    this.confirmDeletion.markAsTouched();
    if (this.confirmDeletion.invalid) return this.focusInvalid(form);
    if (confirm('¿Eliminar definitivamente tu cuenta y sus datos?')) {
      void this.account.delete(this.confirmDeletion.value);
    }
    this.confirmDeletion.reset();
  }
}
