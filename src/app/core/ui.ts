import { DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';

export function message(e: unknown) {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0 || e.status >= 500)
      return 'No se pudo contactar con TaskFlow. Comprueba el servidor.';
    if (e.status === 401) return 'Credenciales incorrectas o sesión vencida.';
    if (e.status === 403) return 'No se autorizó la operación. Revisa tu contraseña.';
    if (e.status === 429) return 'Demasiados intentos. Espera un minuto.';
    if (e.status === 404) return 'El elemento ya no está disponible.';
    if (e.error?.detail) return String(e.error.detail);
    if (e.status === 409) return 'La operación entra en conflicto con los datos actuales.';
  }
  return 'No se pudo completar la operación. Revisa los datos.';
}
@Injectable({ providedIn: 'root' })
export class Ui {
  private html = inject(DOCUMENT).documentElement;
  readonly light = signal(localStorage.getItem('tf-theme') === 'light');
  readonly expanded = signal(localStorage.getItem('tf-navigation') === 'expanded');
  toggleNavigation() {
    this.expanded.update((v) => !v);
    localStorage.setItem('tf-navigation', this.expanded() ? 'expanded' : 'compact');
  }
  readonly notice = signal('');
  private timeout?: ReturnType<typeof setTimeout>;
  constructor() {
    this.html.classList.toggle('light', this.light());
  }
  theme() {
    this.light.update((v) => !v);
    this.html.classList.toggle('light', this.light());
    localStorage.setItem('tf-theme', this.light() ? 'light' : 'dark');
  }
  toast(text: string) {
    clearTimeout(this.timeout);
    this.notice.set(text);
    this.timeout = setTimeout(() => this.notice.set(''), 4300);
  }
}
