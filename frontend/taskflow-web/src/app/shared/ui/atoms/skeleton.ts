import { Component } from '@angular/core';
@Component({
  selector: 'app-skeleton',
  host: { 'aria-hidden': 'true' },
  template: '',
  styles: `
    :host {
      display: block;
      height: 14px;
      border-radius: 5px;
      background: color-mix(in srgb, var(--color-muted) 17%, transparent);
    }
    @media (prefers-reduced-motion: no-preference) {
      :host {
        animation: pulse 1.4s ease-in-out infinite alternate;
      }
    }
    @keyframes pulse {
      to {
        opacity: 0.42;
      }
    }
  `,
})
export class Skeleton {}
