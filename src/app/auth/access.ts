import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Session } from '../core/session';
import { Router } from '@angular/router';
import { Ui } from '../core/ui';

export const headings = {
  login: 'Iniciar sesión',
  registro: 'Crear cuenta',
  recuperar: 'Recuperar acceso',
  restablecer: 'Nueva contraseña',
  verificar: 'Verificar correo',
};
export type Mode = keyof typeof headings;
@Injectable({ providedIn: 'root' })
export class Access {
  private session = inject(Session);
  private router = inject(Router);
  private ui = inject(Ui);
  private http = inject(HttpClient);
  async submit(mode: Mode, email: string, password: string, name: string, code: string) {
    const post = (path: string, body: object) =>
      firstValueFrom(this.http.post('/api/auth/' + path, body));
    switch (mode) {
      case 'login':
        await this.session.login(email, password);
        break;
      case 'registro':
        await post('register', { email, password, name });
        this.ui.toast('Cuenta creada. Inicia sesión.');
        break;
      case 'recuperar':
        await post('recovery', { email });
        this.ui.toast('Si existe la cuenta, recibirás un código.');
        break;
      case 'restablecer':
        await post('reset', { code, newPassword: password });
        this.session.clear();
        this.ui.toast('Contraseña actualizada.');
        break;
      case 'verificar':
        await post('verify', { code });
        this.ui.toast('Correo verificado.');
        break;
    }
    await this.router.navigateByUrl(
      mode === 'login'
        ? '/hoy'
        : mode === 'recuperar'
          ? '/restablecer'
          : mode === 'verificar' && this.session.profile()
            ? '/cuenta'
            : '/login',
    );
  }
}
