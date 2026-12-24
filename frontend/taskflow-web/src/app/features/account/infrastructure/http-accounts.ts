import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Accounts, Device, Settings } from '../application/accounts';

@Injectable()
export class HttpAccounts extends Accounts {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/users/me';

  settings() {
    return firstValueFrom(this.http.get<Settings>(this.base + '/settings'));
  }

  sessions() {
    return firstValueFrom(this.http.get<Device[]>(this.base + '/sessions'));
  }

  revoke(id?: string) {
    return firstValueFrom(this.http.delete<void>(this.base + '/sessions' + (id ? '/' + id : '')));
  }

  verify() {
    return firstValueFrom(this.http.post<void>(this.base + '/verification', {}));
  }

  rename(id: string, name: string, currentPassword: string) {
    return firstValueFrom(
      this.http.patch<void>('/api/users/' + id + '/name', { name, currentPassword }),
    );
  }

  change(currentPassword: string, newPassword: string) {
    return firstValueFrom(
      this.http.put<void>(this.base + '/password', { currentPassword, newPassword }),
    );
  }

  delete(currentPassword: string) {
    return firstValueFrom(this.http.delete<void>(this.base, { body: { currentPassword } }));
  }
}
