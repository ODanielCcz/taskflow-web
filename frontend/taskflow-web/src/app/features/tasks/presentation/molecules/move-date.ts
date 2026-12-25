import { Component, input, output } from '@angular/core';
import { Task } from '../../domain/task';

@Component({
  selector: 'app-move-date',
  template: `
    <details>
      <summary class="text-mint" [attr.aria-label]="'Cambiar fecha de ' + task().title">
        Cambiar fecha
      </summary>
      <form
        class="flex flex-wrap gap-2 items-center"
        (submit)="$event.preventDefault(); move.emit(date.value)"
      >
        <input
          class="field"
          #date
          type="date"
          [value]="task().dueDate ?? ''"
          min="0001-01-01"
          max="9999-12-31"
          required
          [attr.aria-label]="'Nuevo vencimiento de ' + task().title"
        />
        <button class="btn btn-secondary" [disabled]="busy()">Mover</button>
      </form>
    </details>
  `,
  styles: `
    summary {
      cursor: pointer;
      min-height: 44px;
      font-size: 0.85rem;
      font-weight: 500;
      padding-block: 0.48rem;
      margin: 0;
      width: fit-content;
    }
    input {
      width: min(100%, 12rem);
      min-width: 0;
    }
    form {
      margin: 0.3rem 0 0.5rem;
      max-width: 100%;
    }
  `,
})
export class MoveDate {
  readonly task = input.required<Task>();
  readonly busy = input(false);
  readonly move = output<string>();
}
