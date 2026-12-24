import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Preferences } from '@core/preferences';
import { ModalDialog } from '@shared/ui/molecules/modal-dialog';
import { Reminder } from '../../domain/reminder';
import { ReminderInbox } from './reminder-inbox';

// jsdom no implementa showModal. Proyectamos el contenido de la bandeja sin abrir un diálogo nativo.
@Component({ selector: 'app-modal-dialog', template: '<ng-content />' })
class DialogContent {
  readonly busy = input(false);
}

const cases = [
  ['CLAIMED', 'Correo pendiente de confirmación'],
  ['FAILED', 'No se pudo confirmar el envío del correo.'],
  ['SENT', 'Correo enviado'],
  [null, null],
] as const;

it.each(cases)(
  'muestra en la bandeja el estado de correo de un aviso con emailStatus %s',
  (emailStatus, message) => {
    TestBed.configureTestingModule({
      providers: [{ provide: Preferences, useValue: { value: () => ({ timeZone: 'UTC' }) } }],
    }).overrideComponent(ReminderInbox, {
      remove: { imports: [ModalDialog] },
      add: { imports: [DialogContent] },
    });
    const fixture = TestBed.createComponent(ReminderInbox);
    const host: HTMLElement = fixture.nativeElement;
    const reminder: Reminder = {
      id: 'r1',
      taskId: 't1',
      title: 'Revisar el informe',
      remindAt: '2028-02-28T18:00:00Z',
      due: true,
      emailStatus,
    };
    fixture.componentRef.setInput('items', [reminder]);
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('button[aria-label="Recordatorios"]')!.click();
    fixture.detectChanges();

    const row = host.querySelector('li')!;
    expect(row.textContent).toContain(reminder.title);
    if (message === null) {
      expect(row.textContent).not.toMatch(/correo/i);
    } else {
      expect(row.querySelector('small')?.textContent).toBe(message);
    }
  },
);
