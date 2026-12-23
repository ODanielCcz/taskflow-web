import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Ui } from './core/ui';

@Component({ selector: 'app-root', imports: [RouterOutlet], templateUrl: './app.html' })
export class App {
  protected ui = inject(Ui);
}
