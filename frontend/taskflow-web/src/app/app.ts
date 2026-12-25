import { afterNextRender, Component, inject, Injector } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { focusContent } from '@core/navigation';
import { Ui } from '@core/ui';
import { OfflinePanel } from '@shared/ui/organisms/offline-panel';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, OfflinePanel],
  templateUrl: './app.html',
})
export class App {
  protected ui = inject(Ui);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);

  protected pageChanged() {
    // The browser handles a direct entry. A query change reuses the outlet and keeps focus.
    if (!this.router.lastSuccessfulNavigation()) return;
    afterNextRender(
      () => {
        if (document.activeElement === document.body) focusContent();
      },
      { injector: this.injector },
    );
  }
}
