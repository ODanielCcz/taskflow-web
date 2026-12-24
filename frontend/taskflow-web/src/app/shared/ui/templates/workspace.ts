import { Component } from '@angular/core';

import { Brand } from '../atoms/brand';

@Component({
  selector: 'app-workspace',
  imports: [Brand],
  template: `
    <header class="border-b border-line px-6 py-5">
      <app-brand />
    </header>

    <main class="mx-auto max-w-2xl px-5 py-12">
      <ng-content />
    </main>
  `,
})
export class Workspace {}
