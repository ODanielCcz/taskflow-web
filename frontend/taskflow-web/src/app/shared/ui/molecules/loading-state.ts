import { Component, input } from '@angular/core';
import { Skeleton } from '../atoms/skeleton';
@Component({
  selector: 'app-loading-state',
  imports: [Skeleton],
  template: ` <div role="status">
    <span class="sr-only">{{ label() }}</span>
    <div aria-hidden="true" [class]="kind()">
      @switch (kind()) {
        @case ('board') {
          @for (i of [1, 2, 3]; track i) {
            <section>
              <app-skeleton class="title" /><app-skeleton class="block-shape" /><app-skeleton
                class="block-shape"
              />
            </section>
          }
        }
        @case ('calendar') {
          @for (i of days; track i) {
            <app-skeleton />
          }
        }
        @case ('form') {
          @for (i of [1, 2, 3]; track i) {
            <app-skeleton class="title" /><app-skeleton class="field-shape" />
          }
        }
        @case ('stats') {
          @for (i of [1, 2, 3, 4]; track i) {
            <app-skeleton class="title" /><app-skeleton />
          }
        }
        @default {
          @if (kind() === 'list') {
            <app-skeleton class="title" />
          }
          @for (i of kind() === 'detail' ? [1, 2] : [1, 2, 3, 4, 5]; track i) {
            <div class="placeholder">
              <app-skeleton class="box" /><app-skeleton
                [style.width.%]="25 + ((i * 17) % 42)"
              /><app-skeleton class="tail" />
            </div>
          }
        }
      }
    </div>
  </div>`,
  styles: `
    :host {
      display: block;
    }
    [aria-hidden='true']:not(app-skeleton),
    section {
      display: grid;
      gap: 12px;
    }
    .title {
      width: 33%;
      height: 18px;
      margin: 8px 0;
    }
    .field-shape {
      height: 44px;
    }
    .placeholder {
      display: flex;
      align-items: center;
      gap: 14px;
      height: 52px;
      padding: 12px;
      border: 1px solid var(--color-line);
      border-radius: 6px;
    }
    .box {
      width: 19px;
      height: 19px;
      flex-shrink: 0;
    }
    .tail {
      width: 12%;
      margin-left: auto;
    }
    .board {
      grid-template-columns: repeat(3, 1fr);
    }
    .block-shape {
      height: 84px;
    }
    .calendar {
      grid-template-columns: repeat(7, 1fr);
    }
    .calendar app-skeleton {
      height: 42px;
    }
    @media (max-width: 540px) {
      .board {
        grid-template-columns: 1fr;
      }
    }
  `,
})
export class LoadingState {
  kind = input<'board' | 'calendar' | 'form' | 'stats' | 'list' | 'detail'>('list');
  label = input('Cargando tareas…');
  days = Array.from({ length: 35 }, (_, i) => i);
}
