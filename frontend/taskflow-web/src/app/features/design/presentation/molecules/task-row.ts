import { Component, input, output } from '@angular/core';

import { TaskItem } from '../../domain/sample-task';

@Component({
  selector: 'app-task-row',
  template: `
    <label
      class="flex cursor-pointer items-center gap-3
             rounded-md border border-line p-4
             hover:bg-panel"
    >
      <input
        type="checkbox"
        class="size-5 accent-mint"
        [checked]="task().done"
        (change)="toggled.emit(task().id)"
      />

      <span [class.line-through]="task().done" [class.text-muted]="task().done">
        {{ task().title }}
      </span>
    </label>
  `,
})
export class TaskRow {
  readonly task = input.required<TaskItem>();

  readonly toggled = output<number>();
}
