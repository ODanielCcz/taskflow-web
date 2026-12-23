import { Component, input, TemplateRef } from '@angular/core';
import { CdkMenuTrigger } from '@angular/cdk/menu';
import { LucideEllipsis } from '@lucide/angular';

@Component({
  selector: 'app-menu-button',
  imports: [CdkMenuTrigger, LucideEllipsis],
  template: `<button
    type="button"
    class="icon more"
    [attr.aria-label]="label()"
    [title]="label()"
    [disabled]="disabled()"
    [cdkMenuTriggerFor]="panel()"
  >
    <svg lucideEllipsis></svg>
  </button>`,
})
export class MenuButton {
  label = input.required<string>();
  panel = input.required<TemplateRef<unknown>>();
  disabled = input(false);
}
