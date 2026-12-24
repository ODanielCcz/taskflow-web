import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import {
  HttpClient,
  HttpContext,
  HttpContextToken,
  HttpErrorResponse,
  HttpInterceptorFn,
} from '@angular/common/http';
import { Router } from '@angular/router';
import { bindDrafts, clearDrafts, listDrafts, sessionKey as marker } from '../../pwa/drafts.js';
import { catchError, firstValueFrom, from, switchMap, throwError } from 'rxjs';

interface Access {
  accessToken: string;
}
const options = { headers: { 'X-TaskFlow-Web': '1' } };
const verifyingRenewal = new HttpContextToken(() => false);
export interface Profile {
  id: string;
  name: string;
}

interface ActiveSession {
  owner: string;
  token?: string;
  renewal?: Promise<string>;
  restoring?: Promise<boolean>;
}

@Injectable({ providedIn: 'root' })
export class Session {
  private http = inject(HttpClient);
  private router = inject(Router);

  private active?: ActiveSession;
  private user = signal<Profile | null>(null);
  readonly profile = this.user.asReadonly();

  private get currentSession() {
    return this.active && this.current(this.active) ? this.active : undefined;
  }

  get token() {
    return this.currentSession?.token;
  }

  get owner() {
    return this.currentSession?.owner;
  }

  constructor() {
    const sync = (event: StorageEvent) => {
      if (event.key !== marker && event.key !== null) return;
      if (this.active && !this.current(this.active)) {
        clearDrafts(this.active.owner);
        const signedIn = !!this.profile();
        this.reset();
        if (signedIn) this.openLogin();
      }
    };
    window.addEventListener('storage', sync);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', sync));
  }

  private current(session: ActiveSession) {
    return this.active === session && localStorage.getItem(marker) === session.owner;
  }

  private reset() {
    this.active = undefined;
    this.user.set(null);
  }

  private openLogin() {
    // Offline the lazy login bundle may be unavailable. A fresh navigation
    // removes the previous account's page and opens the public fallback.
    void this.router.navigateByUrl('/login', { replaceUrl: true }).catch(() => {
      if (!this.profile()) location.replace('/login');
    });
  }

  private exclusive<T>(action: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request('taskflow-session', action) : action();
  }

  async login(email: string, password: string) {
    const session = await this.exclusive(async () => {
      const result = await firstValueFrom(
        this.http.post<Access>('/api/auth/login', { email, password }, options),
      );
      this.reset();
      const previous = localStorage.getItem(marker);
      if (previous) clearDrafts(previous);
      const owner = crypto.randomUUID();
      localStorage.setItem(marker, owner);
      this.active = { owner, token: result.accessToken };
      return this.active;
    });
    try {
      await this.loadProfile();
      if (!this.current(session)) throw new Error('Sesión finalizada');
    } catch (e) {
      if (this.current(session)) await this.logout();
      throw e;
    }
  }

  async loadProfile() {
    const session = this.active;
    if (!session || !this.current(session)) return;
    const user = await firstValueFrom(this.http.get<Profile>('/api/users/me'));
    if (this.current(session)) {
      if (this.profile() && this.profile()?.id !== user.id) {
        this.clear();
        throw new Error('Sesión finalizada');
      }
      try {
        bindDrafts(session.owner, user.id);
      } catch {
        // A full browser storage quota must not prevent access to online tasks.
      }
      this.user.set(user);
    }
  }

  restore() {
    if (this.active && !this.current(this.active)) this.reset();
    if (this.profile()) return Promise.resolve(true);
    const owner = localStorage.getItem(marker);
    if (!owner) return Promise.resolve(false);
    this.active ??= { owner };
    const session = this.active;
    session.restoring ??= this.resume(session).finally(() => {
      session.restoring = undefined;
    });
    return session.restoring;
  }

  private async resume(session: ActiveSession) {
    try {
      await this.rotate(session);
      if (!this.current(session)) return false;
      await this.loadProfile();
      return this.current(session) && !!this.profile();
    } catch (e) {
      if (this.current(session) && e instanceof HttpErrorResponse && e.status === 401) {
        clearDrafts(session.owner);
        localStorage.removeItem(marker);
      }
      if (this.active === session) this.reset();
      return false;
    }
  }

  private rotate(session: ActiveSession) {
    session.renewal ??= this.exclusive(async () => {
      if (!this.current(session)) throw new Error('Sesión finalizada');
      const result = await firstValueFrom(this.http.post<Access>('/api/auth/refresh', {}, options));
      if (!this.current(session)) throw new Error('Sesión finalizada');
      const previous = this.profile();
      if (previous) {
        // Do not replay queued writes if the refresh cookie now belongs to a
        // different person, even if the browser's session marker survived.
        const user = await firstValueFrom(
          this.http.get<Profile>('/api/users/me', {
            context: new HttpContext().set(verifyingRenewal, true),
            headers: { Authorization: 'Bearer ' + result.accessToken },
            timeout: 10000,
          }),
        );
        if (!this.current(session)) throw new Error('Sesión finalizada');
        if (user?.id !== previous.id) throw new HttpErrorResponse({ status: 401 });
      }
      session.token = result.accessToken;
      return result.accessToken;
    }).finally(() => {
      session.renewal = undefined;
    });
    return session.renewal;
  }

  async renew(token: string, owner: string) {
    const session = this.active;
    if (!session?.token || session.owner !== owner || !this.current(session)) {
      throw new Error('Sesión finalizada');
    }
    if (token !== session.token) return session.token;
    try {
      return await this.rotate(session);
    } catch (e) {
      if (this.current(session) && e instanceof HttpErrorResponse && e.status === 401) this.clear();
      throw e;
    }
  }

  clear() {
    if (this.active && this.current(this.active)) {
      clearDrafts(this.active.owner);
      localStorage.removeItem(marker);
    }
    this.reset();
    this.openLogin();
  }

  async logout() {
    const session = this.active;
    await this.exclusive(async () => {
      if (!session || !this.current(session)) return;
      if (
        listDrafts(session.owner).length &&
        !confirm('Tienes tareas sin sincronizar. Si sales, se descartarán. ¿Salir de todos modos?')
      )
        return;
      this.clear();
      await firstValueFrom(this.http.post('/api/auth/logout', {}, options)).catch(() =>
        alert('Sesión local cerrada. No se pudo revocar la sesión en el servidor.'),
      );
    });
  }
}

/** Solo permite aplicar resultados a la vista y la sesión que iniciaron la operación. */
export function injectSessionCheck() {
  const scope = inject(DestroyRef);
  const session = inject(Session);
  const owner = session.owner;
  return () => !scope.destroyed && owner !== undefined && session.owner === owner;
}

export const bearer: HttpInterceptorFn = (req, next) => {
  if (
    req.context.get(verifyingRenewal) ||
    !req.url.startsWith('/api/') ||
    req.url.startsWith('/api/auth/')
  )
    return next(req);
  const session = inject(Session);
  const owner = session.owner;
  const token = session.token;
  if (!token || !owner) return next(req);
  const send = (value: string) =>
    next(req.clone({ setHeaders: { Authorization: 'Bearer ' + value } }));
  return send(token).pipe(
    catchError((e: HttpErrorResponse) =>
      e.status === 401 && owner === session.owner
        ? from(session.renew(token, owner)).pipe(switchMap(send))
        : throwError(() => e),
    ),
  );
};
