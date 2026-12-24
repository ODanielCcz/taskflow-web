import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Ui } from '@core/ui';
import { OfflinePanel } from '@shared/ui/organisms/offline-panel';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, OfflinePanel],
  templateUrl: './app.html',
})
export class App {
  protected ui = inject(Ui);
}
