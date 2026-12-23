import { DatePicker } from '../../shared/molecules/date-picker';
import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { Draft, Priority, Task } from '../application/tasks';

@Component({
  selector: 'app-editor',
  imports: [DatePicker],
  template: ` <form class="stack" (submit)="submit($event)">
    <h2>{{ task() ? 'Editar tarea' : 'Nueva tarea' }}</h2>
    <label
      >Título<input class="field" #title name="title" required [value]="task()?.title ?? ''"
    /></label>
    <label
      >Descripción<textarea
        class="field"
        name="description"
        [value]="task()?.description ?? ''"
      ></textarea>
    </label>
    <div>
      Vencimiento<app-date-picker
        fieldName="date"
        [value]="task() ? (task()?.dueDate ?? '') : date()"
      />
    </div>
    <label
      >Prioridad<select class="field" name="priority" [value]="task()?.priority ?? 'NORMAL'">
        <option value="HIGH">Alta</option>
        <option value="NORMAL">Normal</option>
        <option value="LOW">Baja</option>
      </select></label
    >
    <label>Categoría<input class="field" name="category" [value]="task()?.category ?? ''" /></label>
    <label
      >Etiquetas separadas por comas<input
        class="field"
        name="tags"
        [value]="task()?.tags?.join(', ') ?? ''"
    /></label>
    <button class="btn" [disabled]="busy()">Guardar</button
    ><button type="button" class="btn btn-secondary" (click)="cancelled.emit()">Cancelar</button>
  </form>`,
})
export class Editor {
  private title = viewChild.required<ElementRef<HTMLInputElement>>('title');
  constructor() {
    afterNextRender(() => this.title().nativeElement.focus());
  }

  task = input<Task>();
  date = input('');
  busy = input(false);
  save = output<Draft>();
  cancelled = output<void>();
  submit(event: Event) {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const value = (key: string) => String(data.get(key) ?? '').trim();
    this.save.emit({
      title: value('title'),
      description: value('description') || null,
      priority: value('priority') as Priority,
      dueDate: value('date') || null,
      category: value('category') || null,
      tags: value('tags')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    });
  }
}
