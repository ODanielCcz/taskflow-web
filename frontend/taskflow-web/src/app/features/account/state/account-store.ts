import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { injectSessionCheck, Session } from '@core/session';
import { message, Ui } from '@core/ui';
import { Accounts, Device, Settings } from '../application/accounts';

type Area = 'load' | 'sessions' | 'verify' | 'rename' | 'password' | 'delete';

@Injectable()
export class AccountStore {
  private readonly api = inject(Accounts);
  private readonly session = inject(Session);
  private readonly active = injectSessionCheck();
  private readonly ui = inject(Ui);
  private readonly router = inject(Router);
  readonly profile = this.session.profile;
  private readonly accountSettings = signal<Settings | null>(null);
  readonly settings = this.accountSettings.asReadonly();
  private readonly activeDevices = signal<Device[] | null>(null);
  readonly devices = this.activeDevices.asReadonly();
  private readonly pending = signal(false);
  readonly busy = this.pending.asReadonly();
  private readonly failure = signal<{ area: Area; text: string } | null>(null);

  error(area: Area) {
    const issue = this.failure();
    return issue?.area === area ? issue.text : '';
  }

  private async run<T>(
    area: Area,
    request: () => Promise<T>,
    apply: (value: T) => void | Promise<void>,
  ) {
    if (this.busy() || !this.active()) return;
    this.failure.set(null);
    this.pending.set(true);
    try {
      const result = await request();
      if (this.active()) await apply(result);
    } catch (error) {
      if (this.active()) this.failure.set({ area, text: message(error) });
    } finally {
      this.pending.set(false);
    }
  }

  load() {
    return this.run(
      'load',
      () => Promise.allSettled([this.api.settings(), this.api.sessions()]),
      ([settings, sessions]) => {
        if (settings.status === 'rejected') throw settings.reason;
        this.accountSettings.set(settings.value);
        if (sessions.status === 'rejected') {
          this.failure.set({ area: 'sessions', text: message(sessions.reason) });
          return;
        }
        this.activeDevices.set(sessions.value);
      },
    );
  }

  retrySessions() {
    return this.run(
      'sessions',
      () => this.api.sessions(),
      (devices) => this.activeDevices.set(devices),
    );
  }

  revoke(id?: string) {
    return this.run(
      'sessions',
      () => this.api.revoke(id),
      () => {
        if (!id) this.session.clear();
        else
          this.activeDevices.update(
            (devices) => devices?.filter((device) => device.id !== id) ?? null,
          );
      },
    );
  }

  verify() {
    return this.run(
      'verify',
      () => this.api.verify(),
      () => {
        void this.router.navigateByUrl('/verificar');
      },
    );
  }

  async rename(name: string, currentPassword: string) {
    const user = this.profile();
    if (!user) return;
    await this.run(
      'rename',
      () => this.api.rename(user.id, name, currentPassword),
      async () => {
        await this.session.loadProfile();
        if (this.active()) this.ui.toast('Nombre actualizado');
      },
    );
  }

  change(currentPassword: string, newPassword: string) {
    return this.run(
      'password',
      () => this.api.change(currentPassword, newPassword),
      () => {
        this.session.clear();
        this.ui.toast('Contraseña cambiada. Vuelve a entrar.');
      },
    );
  }

  delete(currentPassword: string) {
    return this.run(
      'delete',
      () => this.api.delete(currentPassword),
      () => this.session.clear(),
    );
  }
}
