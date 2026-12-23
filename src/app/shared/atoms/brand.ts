import { Component } from '@angular/core';

@Component({
  selector: 'app-brand',
  template: `
    <span class="flex items-center gap-3 text-xl font-bold">
      <svg aria-hidden="true" viewBox="0 0 32 28" class="w-[1.45em] fill-mint">
        <path
          d="M1 18h8v9H1z
             M12 10h8v10l-8 7z
             M23 1h8v10l-8 7z"
        />
      </svg>

      TaskFlow
    </span>
  `,
})
export class Brand {}
