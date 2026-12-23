import { LoadingState } from '../../shared/molecules/loading-state';
import { Component, computed, input, output } from '@angular/core';
import { LucideBriefcase } from '@lucide/angular';
import { Item, priorities, Task } from '../application/tasks';

@Component({
  selector: 'app-detail',
  imports: [LoadingState, LucideBriefcase],
  template: ` @let t = task();
    <section class="stack">
      <h2>{{ t.title }}</h2>
      <div class="flex flex-wrap gap-2">
        <span class="badge inline-flex gap-2 items-center"
          ><svg lucideBriefcase class="size-4"></svg>{{ t.category || 'Sin categoría' }}</span
        >
        @if (t.priority !== 'NORMAL') {
          <span class="badge">{{ priorities[t.priority] }}</span>
        }
        @for (tag of t.tags; track tag) {
          <span class="text-mint">#{{ tag }}</span>
        }
      </div>
      <p class="whitespace-pre-line">{{ t.description }}</p>
      <hr />
      @if (reading()) {
        <app-loading-state kind="detail" label="Cargando subtareas…" />
      }
      @for (i of items(); track i.id) {
        <div class="flex items-center gap-3">
          <label class="flex gap-3 flex-1"
            ><input
              type="checkbox"
              class="check shrink-0"
              [checked]="i.done"
              [disabled]="busy()"
              (click)="$event.preventDefault(); check.emit(i)"
            />{{ i.title }}</label
          >
          <button
            class="icon"
            [attr.aria-label]="'Eliminar ' + i.title"
            [disabled]="busy()"
            (click)="remove.emit(i)"
          >
            ×
          </button>
        </div>
      }
      @if (items().length) {
        <div class="flex items-center gap-4">
          <progress
            aria-label="Avance"
            class="flex-1 accent-mint"
            [value]="done()"
            [max]="items().length"
          ></progress
          >{{ done() }}/{{ items().length }}
        </div>
      }
      <form class="flex gap-2" (submit)="$event.preventDefault(); add.emit(title)">
        <input
          class="field min-w-0"
          placeholder="Nueva subtarea"
          aria-label="Nueva subtarea"
          required
          #title
        /><button class="btn btn-secondary" [disabled]="busy()">Añadir</button>
      </form>
    </section>`,
})
export class Detail {
  task = input.required<Task>();
  items = input.required<Item[]>();
  reading = input(false);
  busy = input(false);

  add = output<HTMLInputElement>();
  remove = output<Item>();
  check = output<Item>();
  priorities = priorities;
  done = computed(() => this.items().filter((i) => i.done).length);
}
