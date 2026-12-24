import { Component, inject, OnInit, signal } from '@angular/core';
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

  protected rename(name: string) {
    this.confirmName.markAsTouched();
    if (this.confirmName.invalid || this.account.busy()) return;
    void this.account.rename(name.trim(), this.confirmName.value);
    this.confirmName.reset();
  }

  protected change() {
    this.current.markAsTouched();
    this.replacement.markAsTouched();
    if (this.current.invalid || this.replacement.invalid || this.account.busy()) return;
    void this.account.change(this.current.value, this.replacement.value);
    this.current.reset();
    this.replacement.reset();
  }

  protected erase() {
    this.confirmDeletion.markAsTouched();
    if (this.confirmDeletion.invalid || this.account.busy()) return;
    if (confirm('¿Eliminar definitivamente tu cuenta y sus datos?')) {
      void this.account.delete(this.confirmDeletion.value);
    }
    this.confirmDeletion.reset();
  }
}
