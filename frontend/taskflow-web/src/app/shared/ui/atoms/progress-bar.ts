import { Component, input } from '@angular/core';

@Component({
  selector: 'app-progress-bar',
  host: { class: 'block min-w-0' },
  template: `
    <progress
      class="block w-full accent-mint"
      [attr.aria-label]="label()"
      [attr.aria-valuetext]="description()"
      [value]="value()"
      [max]="total() || 1"
    ></progress>
  `,
})
export class ProgressBar {
  readonly label = input.required<string>();
  readonly description = input<string | null>(null);
  readonly value = input.required<number>();
  readonly total = input.required<number>();
}
