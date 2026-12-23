import { inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Router } from '@angular/router';
import { catchError, firstValueFrom, from, switchMap, throwError } from 'rxjs';

interface Pair {
  accessToken: string;
  refreshToken: string;
}
export interface Profile {
  id: string;
  name: string;
}

@Injectable({ providedIn: 'root' })
export class Session {
  private http = inject(HttpClient);
  private router = inject(Router);
  private pair: Pair | null = null;
  private renewal?: Promise<string>;
  readonly profile = signal<Profile | null>(null);
  get token() {
    return this.pair?.accessToken;
  }
  async login(email: string, password: string) {
    this.pair = await firstValueFrom(this.http.post<Pair>('/api/auth/login', { email, password }));
    try {
      await this.loadProfile();
    } catch (e) {
      await this.logout();
      throw e;
    }
  }
  async loadProfile() {
    const profile = await firstValueFrom(this.http.get<Profile>('/api/users/me'));
    if (this.pair) this.profile.set(profile);
  }
  renew(token: string) {
    if (!this.pair) return Promise.reject(new Error('Sesión finalizada'));
    if (this.token !== token) return Promise.resolve(this.pair.accessToken);
    const previous = this.pair;
    return (this.renewal ??= firstValueFrom(
      this.http.post<Pair>('/api/auth/refresh', { refreshToken: previous.refreshToken }),
    )
      .then((pair) => {
        if (this.pair !== previous) throw new Error('Sesión finalizada');
        this.pair = pair;
        return pair.accessToken;
      })
      .catch((e) => {
        if (this.pair === previous) this.clear();
        throw e;
      })
      .finally(() => {
        this.renewal = undefined;
      }));
  }
  clear() {
    this.profile.set(null);
    this.pair = null;
    void this.router.navigateByUrl('/login', { replaceUrl: true });
  }
  async logout() {
    await this.renewal?.catch(() => undefined);
    const refreshToken = this.pair?.refreshToken;
    this.clear();
    if (refreshToken)
      await firstValueFrom(this.http.post('/api/auth/logout', { refreshToken })).catch(() =>
        alert('Sesión local cerrada. No se pudo revocar la sesión en el servidor.'),
      );
  }
}

export const bearer: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith('/api/') || req.url.startsWith('/api/auth/')) return next(req);
  const session = inject(Session);
  const token = session.token;
  if (!token) return next(req);
  const send = (value: string) =>
    next(req.clone({ setHeaders: { Authorization: 'Bearer ' + value } }));
  return send(token).pipe(
    catchError((e: HttpErrorResponse) =>
      e.status === 401 ? from(session.renew(token)).pipe(switchMap(send)) : throwError(() => e),
    ),
  );
};
