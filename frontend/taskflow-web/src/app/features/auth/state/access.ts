import { inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { Session } from '@core/session';
import { Ui } from '@core/ui';
import { AccessApi, AccessFields } from '../application/access';
import { Mode } from '../application/access-modes';

@Injectable()
export class Access {
  private readonly api = inject(AccessApi);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly ui = inject(Ui);

  async submit(mode: Mode, fields: AccessFields) {
    const email = fields.email.trim();
    const code = fields.code.trim();
    let destination = '/login';
    switch (mode) {
      case 'login':
        await this.session.login(email, fields.password);
        destination = '/inicio';
        break;
      case 'registro':
        await this.api.register(fields.name.trim(), email, fields.password);
        this.ui.toast('Cuenta creada. Inicia sesión.');
        break;
      case 'recuperar':
        await this.api.recover(email);
        this.ui.toast('Si existe la cuenta, recibirás un código.');
        destination = '/restablecer';
        break;
      case 'restablecer':
        await this.api.reset(code, fields.password);
        this.ui.toast('Contraseña actualizada.');
        this.session.clear();
        return;
      case 'verificar':
        await this.api.verify(code);
        this.ui.toast('Correo verificado.');
        if (this.session.profile()) destination = '/cuenta';
        break;
    }
    await this.router.navigateByUrl(destination);
  }
}
