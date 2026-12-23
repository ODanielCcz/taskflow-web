import { inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, from, switchMap, throwError } from 'rxjs';

interface Access {
  accessToken: string;
}
const marker = 'tf-login';
const options = { headers: { 'X-TaskFlow-Web': '1' } };
export interface Profile {
  id: string;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class Session {
  private http = inject(HttpClient);
  private router = inject(Router);

  private access?: string;
  private renewal?: Promise<string>;
  private restoring?: Promise<boolean>;
  private generation = 0;
  readonly profile = signal<Profile | null>(null);
  get epoch() {
    return this.generation;
  }
  get token() {
    return this.access;
  }
  constructor() {
    window.addEventListener('storage', (event) => {
      if (event.key === marker && this.profile()) {
        this.reset();
        void this.router.navigateByUrl('/login', { replaceUrl: true });
      }
    });
  }
  private reset() {
    this.generation++;
    this.access = undefined;
    this.profile.set(null);
  }
  private exclusive<T>(action: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request('taskflow-session', action) : action();
  }
  async login(email: string, password: string) {
    await this.exclusive(async () => {
      const result = await firstValueFrom(
        this.http.post<Access>('/api/auth/login', { email, password }, options),
      );
      this.reset();
      this.access = result.accessToken;
      localStorage.setItem(marker, crypto.randomUUID());
    });
    try {
      await this.loadProfile();
    } catch (e) {
      await this.logout();
      throw e;
    }
  }
  async loadProfile() {
    const epoch = this.generation;
    const user = await firstValueFrom(this.http.get<Profile>('/api/users/me'));
    if (this.access && epoch === this.generation) this.profile.set(user);
  }
  restore() {
    if (this.profile()) return Promise.resolve(true);
    if (!localStorage.getItem(marker)) return Promise.resolve(false);
    return (this.restoring ??= this.resume().finally(() => {
      this.restoring = undefined;
    }));
  }
  private async resume() {
    try {
      await this.rotate();
      await this.loadProfile();
      return !!this.profile();
    } catch (e) {
      this.reset();
      if (e instanceof HttpErrorResponse && e.status === 401) localStorage.removeItem(marker);
      return false;
    }
  }
  private rotate() {
    const epoch = this.generation;
    const owner = localStorage.getItem(marker);
    return (this.renewal ??= this.exclusive(async () => {
      if (!owner || localStorage.getItem(marker) !== owner || epoch !== this.generation)
        throw new Error('Sesión finalizada');
      const result = await firstValueFrom(this.http.post<Access>('/api/auth/refresh', {}, options));
      if (epoch !== this.generation || localStorage.getItem(marker) !== owner)
        throw new Error('Sesión finalizada');
      this.access = result.accessToken;
      return result.accessToken;
    }).finally(() => {
      this.renewal = undefined;
    }));
  }
  async renew(token: string) {
    if (!this.access) throw new Error('Sesión finalizada');
    if (token !== this.access) return this.access;
    const epoch = this.generation;
    try {
      return await this.rotate();
    } catch (e) {
      if (epoch === this.generation) this.clear();
      throw e;
    }
  }
  clear() {
    this.reset();
    localStorage.removeItem(marker);
    void this.router.navigateByUrl('/login', { replaceUrl: true });
  }
  async logout() {
    await this.exclusive(async () => {
      this.clear();
      await firstValueFrom(this.http.post('/api/auth/logout', {}, options)).catch(() =>
        alert('Sesión local cerrada. No se pudo revocar la sesión en el servidor.'),
      );
    });
  }
}

export const bearer: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/') || req.url.startsWith('/api/auth/')) return next(req);
  const session = inject(Session);
  const epoch = session.epoch;
  const token = session.token;
  if (!token) return next(req);
  const send = (value: string) =>
    next(req.clone({ setHeaders: { Authorization: 'Bearer ' + value } }));
  return send(token).pipe(
    catchError((e: HttpErrorResponse) =>
      e.status === 401 && epoch === session.epoch
        ? from(session.renew(token)).pipe(switchMap(send))
        : throwError(() => e),
    ),
  );
};
