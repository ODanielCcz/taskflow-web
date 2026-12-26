import { HttpErrorResponse } from '@angular/common/http';
import { PermissionDenied } from '../permission-denied';

export function hasHttpStatus(error: unknown, status: number): error is HttpErrorResponse {
  return error instanceof HttpErrorResponse && error.status === status;
}

/** Render a missing shared resource just like a revoked permission. */
export function rethrowAccess(error: unknown): never {
  if (error instanceof HttpErrorResponse && (error.status === 403 || error.status === 404)) {
    throw new PermissionDenied(
      error.error?.detail || 'El elemento ya no está disponible o tu acceso cambió.',
      { cause: error },
    );
  }
  throw error;
}
