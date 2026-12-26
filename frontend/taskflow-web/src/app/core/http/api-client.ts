import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, finalize, firstValueFrom, fromEvent, takeUntil } from 'rxjs';
import { QueryCache } from '../query-cache';
import { rethrowAccess } from './access-error';

export type WriteMethod = 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  params?: Record<string, string | number>;
  headers?: Record<string, string>;
}

@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);
  private readonly cache = inject(QueryCache);

  request<T = void>(
    method: 'GET' | WriteMethod,
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ) {
    const request = this.http
      .request<T>(method, '/api/' + path, { body, ...options })
      .pipe(catchError(rethrowAccess));
    // The server may have committed a write even when the response was lost.
    return firstValueFrom(
      method === 'GET' ? request : request.pipe(finalize(() => this.cache.invalidate())),
    );
  }

  cached<T>(path: string, reusable: (value: T) => boolean) {
    return this.cache.read('/api/' + path, () => this.request<T>('GET', path), reusable);
  }

  // An autocomplete request must not cancel a shared list read.
  cancellable<T>(path: string, signal: AbortSignal): Promise<T | null> {
    if (signal.aborted) return Promise.resolve(null);
    const request = this.http
      .get<T>('/api/' + path)
      .pipe(takeUntil(fromEvent(signal, 'abort')), catchError(rethrowAccess));
    return firstValueFrom(request, { defaultValue: null });
  }
}
