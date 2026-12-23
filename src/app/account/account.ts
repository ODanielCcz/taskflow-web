import { inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Session } from '../core/session';
import { message, Ui } from '../core/ui';
import { Router } from '@angular/router';

interface Settings {
  email: string;
  verified: boolean;
  role: string;
}
interface Device {
  id: string;
  expiresAt: string;
}
@Injectable()
export class Account {
  private http = inject(HttpClient);
  private session = inject(Session);
  private ui = inject(Ui);
  private router = inject(Router);
  profile = this.session.profile.asReadonly();
  settings = signal<Settings | null>(null);
  devices = signal<Device[]>([]);
  busy = signal(false);
  private base = '/api/users/me';
  private async run(fn: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await fn();
    } catch (e) {
      this.ui.toast(message(e));
    } finally {
      this.busy.set(false);
    }
  }
  load() {
    return this.run(async () => {
      this.settings.set(await firstValueFrom(this.http.get<Settings>(this.base + '/settings')));
      await this.sessions();
    });
  }
  private async sessions() {
    this.devices.set(await firstValueFrom(this.http.get<Device[]>(this.base + '/sessions')));
  }
  revoke(id = '') {
    return this.run(async () => {
      await firstValueFrom(this.http.delete(this.base + '/sessions' + (id ? '/' + id : '')));
      if (id) await this.sessions();
      else this.session.clear();
    });
  }
  verify() {
    return this.run(async () => {
      await firstValueFrom(this.http.post(this.base + '/verification', {}));
      await this.router.navigateByUrl('/verificar');
    });
  }
  rename(name: string, currentPassword: string) {
    return this.run(async () => {
      await firstValueFrom(
        this.http.patch('/api/users/' + this.profile()?.id + '/name', { name, currentPassword }),
      );
      await this.session.loadProfile();
      this.ui.toast('Nombre actualizado');
    });
  }
  change(currentPassword: string, newPassword: string) {
    return this.run(async () => {
      await firstValueFrom(
        this.http.put(this.base + '/password', { currentPassword, newPassword }),
      );
      this.session.clear();
      this.ui.toast('Contraseña cambiada. Vuelve a entrar.');
    });
  }
  delete(currentPassword: string) {
    return this.run(async () => {
      await firstValueFrom(this.http.delete(this.base, { body: { currentPassword } }));
      this.session.clear();
    });
  }
}
