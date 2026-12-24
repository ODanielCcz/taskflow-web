import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { QueryCache } from '../query-cache';
import { rethrowAccess } from './access-error';

@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(QueryCache);

  // Los proyectos, los accesos y el historial pueden cambiar en otros dispositivos.
  async request<T = void>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    params?: Record<string, string | number>,
  ) {
    try {
      return await firstValueFrom(this.http.request<T>(method, '/api/' + path, { body, params }));
    } catch (e) {
      rethrowAccess(e);
    } finally {
      if (method !== 'GET') this.cache.invalidate();
    }
  }
}
