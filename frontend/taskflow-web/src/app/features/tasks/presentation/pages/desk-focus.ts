import { afterNextRender, DestroyRef, ElementRef, inject, Injector } from '@angular/core';
import { focusContent } from '@core/navigation';

type Destination = 'row' | 'date' | 'undo' | 'subtask' | { check: string };

/** Restore the initiating control, or its replacement when a write rebuilt the list. */
export class DeskFocus {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly lifetime = inject(DestroyRef);
  private opener?: HTMLElement;
  private taskId?: string;
  private pending = false;

  remember(id?: string) {
    const active = document.activeElement;
    this.opener =
      active instanceof HTMLElement && this.host.contains(active) && !active.closest('aside')
        ? active
        : undefined;
    this.taskId = id;
  }

  closed() {
    if (this.pending || document.activeElement !== document.body) return;
    this.opener?.focus();
    if (document.activeElement === document.body) this.restore(this.taskId);
  }

  async after(
    action: Promise<unknown> | void,
    id: string | (() => string | undefined),
    target: Destination = 'row',
  ) {
    const origin = document.activeElement;
    this.pending = true;
    await action;
    if (this.lifetime.destroyed) return;
    afterNextRender(
      () => {
        this.pending = false;
        // A slow write must not take focus back from another control.
        if (document.activeElement !== document.body && document.activeElement !== origin) return;
        if (typeof id === 'function') {
          const next = id();
          if (next) this.row(next)?.focus();
          if (document.activeElement === document.body) focusContent();
        } else this.restore(id, target);
      },
      { injector: this.injector },
    );
  }

  private row(id: string) {
    return this.host.querySelector<HTMLElement>('[data-task-id="' + CSS.escape(id) + '"]');
  }

  private restore(id?: string, target: Destination = 'row') {
    const find = (query: string) => this.host.querySelector<HTMLElement>(query);
    if (target === 'date') find('.date-undo button')?.focus();
    if (target === 'undo' && id) find('[data-undo-id="' + CSS.escape(id) + '"] button')?.focus();
    if (typeof target === 'object') {
      find('[data-subtask-id="' + CSS.escape(target.check) + '"]')?.focus();
    }
    if (target === 'subtask' || typeof target === 'object') {
      if (document.activeElement === document.body) find('app-detail form input')?.focus();
    }
    if (document.activeElement !== document.body) return;
    if (id) this.row(id)?.focus();
    if (document.activeElement === document.body) find('#task-panel')?.focus();
    if (document.activeElement === document.body) focusContent();
  }
}
