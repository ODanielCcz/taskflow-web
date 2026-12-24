import { HttpErrorResponse } from '@angular/common/http';
import { PermissionDenied } from '../permission-denied';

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
