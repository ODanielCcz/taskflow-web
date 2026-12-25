import { Component, input, output } from '@angular/core';
import { LucideTrash2, LucideX } from '@lucide/angular';
@Component({
  selector: 'app-undo-notice',
  imports: [LucideTrash2, LucideX],
  template: `<div
    class="undo-notice"
    (mouseenter)="pausedTimer.emit()"
    (mouseleave)="resumedTimer.emit()"
    (focusin)="pausedTimer.emit()"
    (focusout)="resumedTimer.emit()"
  >
    <svg lucideTrash2></svg>
    <div class="min-w-0">
      <strong>En la papelera</strong>
      <p class="truncate text-muted" [title]="name()">{{ name() }}</p>
    </div>
    <button
      class="text-mint font-semibold min-h-11"
      [attr.aria-description]="name()"
      [disabled]="busy()"
      (click)="undo.emit()"
    >
      Deshacer
    </button>
    <button class="icon" [attr.aria-label]="'Cerrar aviso de ' + name()" (click)="dismiss.emit()">
      <svg lucideX></svg>
    </button>
  </div>`,
})
export class UndoNotice {
  name = input.required<string>();
  busy = input(false);
  undo = output<void>();
  dismiss = output<void>();
  pausedTimer = output<void>();
  resumedTimer = output<void>();
}
