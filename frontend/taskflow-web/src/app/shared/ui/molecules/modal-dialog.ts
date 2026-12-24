import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { LucideX } from '@lucide/angular';

@Component({
  selector: 'app-modal-dialog',
  imports: [LucideX],
  template: `
    <dialog #sheet [attr.aria-label]="title()" (cancel)="$event.preventDefault(); dismiss()">
      <header class="flex items-start justify-between gap-2 mb-5">
        <h2>{{ title() }}</h2>
        <button
          type="button"
          [disabled]="busy()"
          (click)="dismiss()"
          class="icon"
          aria-label="Cerrar diálogo"
        >
          <svg lucideX></svg>
        </button>
      </header>
      <ng-content />
    </dialog>
  `,
  styles: `
    dialog {
      width: min(30rem, calc(100vw - 1.5rem));
      max-height: calc(100dvh - 1.5rem);
      overscroll-behavior: contain;
      margin: auto;
      padding: clamp(1rem, 4vw, 1.6rem);
      border: 1px solid var(--color-line);
      border-radius: 16px;
      background: var(--color-ink);
      color: var(--color-paper);
      box-shadow: 0 18px 60px #0004;
      overflow-wrap: anywhere;
    }
    dialog::backdrop {
      background: #050910a8;
    }
    dialog h2 {
      padding: 0;
      line-height: 1.25;
      font-size: 1.5rem;
      align-self: center;
    }
    .icon svg {
      width: 1.25rem;
    }
  `,
})
export class ModalDialog {
  readonly title = input.required<string>();
  readonly busy = input(false);
  readonly closed = output<void>();
  private readonly sheet = viewChild.required<ElementRef<HTMLDialogElement>>('sheet');

  constructor() {
    const view = inject(DestroyRef);
    afterNextRender(() => {
      const dialog = this.sheet().nativeElement;
      const opener = dialog.ownerDocument.activeElement;
      dialog.showModal();
      // Angular can remove a dialog on form submission without a native close event.
      view.onDestroy(() => {
        if (dialog.open) dialog.close();
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      });
      const field = dialog.querySelector<HTMLInputElement>('input:not([disabled])');
      field?.focus();
    });
  }

  protected dismiss() {
    if (this.busy()) return;
    this.sheet().nativeElement.close();
    this.closed.emit();
  }
}
