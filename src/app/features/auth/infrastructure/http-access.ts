import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AccessApi } from '../application/access';

@Injectable()
export class HttpAccess extends AccessApi {
  private readonly http = inject(HttpClient);

  private post(path: string, body: object) {
    return firstValueFrom(this.http.post<void>('/api/auth/' + path, body));
  }

  register(name: string, email: string, password: string) {
    return this.post('register', { name, email, password });
  }

  recover(email: string) {
    return this.post('recovery', { email });
  }

  reset(code: string, newPassword: string) {
    return this.post('reset', { code, newPassword });
  }

  verify(code: string) {
    return this.post('verify', { code });
  }
}
