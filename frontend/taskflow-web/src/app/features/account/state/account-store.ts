import { inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { injectSessionCheck, Session } from '@core/session';
import { message, Ui } from '@core/ui';
import { Accounts, Device, Settings } from '../application/accounts';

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

  private async run<T>(request: () => Promise<T>, apply: (value: T) => void | Promise<void>) {
    if (this.busy() || !this.active()) return;
    this.pending.set(true);
    try {
      const result = await request();
      if (this.active()) await apply(result);
    } catch (error) {
      if (this.active()) this.ui.toast(message(error));
    } finally {
      this.pending.set(false);
    }
  }

  load() {
    return this.run(
      () => Promise.allSettled([this.api.settings(), this.api.sessions()]),
      ([settings, sessions]) => {
        if (settings.status === 'rejected') throw settings.reason;
        this.accountSettings.set(settings.value);
        if (sessions.status === 'rejected') throw sessions.reason;
        this.activeDevices.set(sessions.value);
      },
    );
  }

  retrySessions() {
    return this.run(
      () => this.api.sessions(),
      (devices) => this.activeDevices.set(devices),
    );
  }

  revoke(id?: string) {
    return this.run(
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
      () => this.api.rename(user.id, name, currentPassword),
      async () => {
        await this.session.loadProfile();
        if (this.active()) this.ui.toast('Nombre actualizado');
      },
    );
  }

  change(currentPassword: string, newPassword: string) {
    return this.run(
      () => this.api.change(currentPassword, newPassword),
      () => {
        this.session.clear();
        this.ui.toast('Contraseña cambiada. Vuelve a entrar.');
      },
    );
  }

  delete(currentPassword: string) {
    return this.run(
      () => this.api.delete(currentPassword),
      () => this.session.clear(),
    );
  }
}
