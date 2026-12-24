import { computed, DestroyRef, DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Preferences } from './preferences';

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
  private readonly preferences = inject(Preferences);
  private readonly media = window.matchMedia?.('(prefers-color-scheme: light)');
  private readonly systemLight = signal(this.media?.matches ?? false);
  readonly light = computed(() => {
    const theme = this.preferences.value().theme;
    return theme === 'light' || (theme === 'system' && this.systemLight());
  });
  private readonly sidebarExpanded = signal(localStorage.getItem('tf-navigation') === 'expanded');
  readonly expanded = this.sidebarExpanded.asReadonly();
  toggleNavigation() {
    this.sidebarExpanded.update((v) => !v);
    localStorage.setItem('tf-navigation', this.expanded() ? 'expanded' : 'compact');
  }
  private readonly notification = signal('');
  readonly notice = this.notification.asReadonly();
  private timeout?: ReturnType<typeof setTimeout>;
  constructor() {
    const update = (event: MediaQueryListEvent) => this.systemLight.set(event.matches);
    this.media?.addEventListener('change', update);
    effect(() => {
      this.html.classList.toggle('light', this.light());
    });
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timeout);
      this.media?.removeEventListener('change', update);
    });
  }
  async theme() {
    if (this.preferences.saving()) return;
    const saved = await this.preferences.setTheme(this.light() ? 'dark' : 'light');
    if (!saved) this.toast('No se pudo sincronizar el tema. Vuelve a intentarlo en Mi cuenta.');
  }
  toast(text: string) {
    clearTimeout(this.timeout);
    this.notification.set(text);
    this.timeout = setTimeout(() => this.notification.set(''), 4300);
  }
}
