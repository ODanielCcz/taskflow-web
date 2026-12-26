import { contentChildren, DestroyRef, Directive, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CdkMenuTrigger, MENU_AIM, Menu, MenuAim } from '@angular/cdk/menu';
import {
  debounceTime,
  filter,
  fromEvent,
  merge,
  startWith,
  Subscription,
  take,
  takeUntil,
} from 'rxjs';

const crossingTime = 140;

@Directive({
  selector: '[appSubmenuAim]',
  providers: [{ provide: MENU_AIM, useExisting: SubmenuAim }],
  host: { '(keydown)': 'cancel()', '(pointerdown)': 'cancel()' },
})
export class SubmenuAim implements MenuAim {
  private readonly destroyRef = inject(DestroyRef);
  private readonly triggers = contentChildren(CdkMenuTrigger, { descendants: true });
  private parent!: HTMLElement;
  private pending?: Subscription;

  initialize(menu: Menu, tracker: Parameters<MenuAim['initialize']>[1]) {
    this.parent = menu.nativeElement;
    tracker.entered
      .pipe(
        // A trigger can retain its previous menu after CDK detaches the overlay.
        filter((item) => item.getMenu()?.nativeElement.isConnected === true),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.cancel());
  }

  toggle(change: () => void) {
    this.cancel();
    const trigger = this.triggers().find((item) => item.isOpen());
    const submenu = trigger?.getMenu();
    if (!trigger || !submenu) return change();

    // A diagonal path can briefly cross a sibling. Only act once the pointer settles.
    this.pending = fromEvent(this.parent, 'pointermove')
      .pipe(
        startWith(null),
        debounceTime(crossingTime),
        take(1),
        takeUntil(merge(trigger.closed, fromEvent(submenu.nativeElement, 'pointerenter'))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => change());
  }

  protected cancel() {
    this.pending?.unsubscribe();
  }
}
