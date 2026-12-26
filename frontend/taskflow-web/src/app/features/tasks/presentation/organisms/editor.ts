import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { DatePicker } from '@shared/ui/molecules/date-picker';
import { Label } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { ProjectSelect } from '../molecules/project-select';
import { TagField } from '../molecules/tag-field';
import { Draft, Priority, Recurrence, Task } from '../../domain/task';
import { levels, priorities } from '../priorities';

@Component({
  selector: 'app-editor',
  imports: [DatePicker, ReactiveFormsModule, ProjectSelect, TagField],
  template: `
    <form class="stack" [formGroup]="form()" (ngSubmit)="submit()" ngNativeValidate>
      <h2 id="task-panel-title" tabindex="-1">{{ task() ? 'Editar tarea' : 'Nueva tarea' }}</h2>
      <label
        >Título
        <input class="field" #title name="title" formControlName="title" required maxlength="150" />
      </label>
      <label
        >Descripción
        <textarea class="field" name="description" formControlName="description"></textarea>
      </label>
      <app-project-select
        [projects]="projects()"
        [allowReassignment]="task()?.capabilities?.reassign ?? true"
        [originalId]="task() ? (task()?.projectId ?? null) : undefined"
        [value]="form().controls.projectId.value"
        [disabled]="busy()"
        (valueChange)="form().controls.projectId.setValue($event)"
      />
      <div>
        Vencimiento
        <app-date-picker
          fieldName="date"
          [value]="form().controls.dueDate.value"
          (valueChange)="form().controls.dueDate.setValue($event)"
        />
      </div>
      <div class="grid gap-1.5">
        <label for="task-repeat">Repetición</label>
        <select
          id="task-repeat"
          [attr.aria-invalid]="needsDate() ? 'true' : null"
          class="field"
          name="recurrence"
          formControlName="recurrence"
          aria-describedby="repeat-hint"
        >
          <option value="">Sin repetición</option>
          <option value="DAILY">Diaria</option>
          <option value="WEEKLY">Semanal</option>
          <option value="MONTHLY">Mensual</option>
        </select>
        <small id="repeat-hint" aria-live="polite" [class.text-danger]="needsDate()">
          @if (needsDate()) {
            Elige una fecha de vencimiento para repetir la tarea.
          } @else if (form().controls.recurrence.value) {
            La siguiente tarea se creará al completar esta.
          }
        </small>
      </div>
      <label
        >Prioridad
        <select class="field" name="priority" formControlName="priority">
          @for (level of levels; track level) {
            <option [value]="level">{{ priorities[level] }}</option>
          }
        </select>
      </label>
      <label
        >Categoría
        <input class="field" name="category" formControlName="category" maxlength="60" />
      </label>
      <app-tag-field
        [labels]="labels()"
        [ownerId]="projectOwner()"
        [value]="form().controls.tags.value"
        [disabled]="busy()"
        (valueChange)="form().controls.tags.setValue($event)"
      />
      @if (error()) {
        <p id="task-save-error" role="alert" class="text-danger">{{ error() }}</p>
      }
      <button
        #submitButton
        class="btn"
        [attr.aria-describedby]="error() ? 'task-save-error' : null"
        [class.opacity-65]="busy()"
        [attr.aria-disabled]="busy() ? 'true' : null"
        [disabled]="needsDate()"
      >
        Guardar
      </button>
      <button type="button" class="btn btn-secondary" (click)="cancelled.emit()">Cancelar</button>
    </form>
  `,
})
export class Editor {
  private readonly title = viewChild.required<ElementRef<HTMLInputElement>>('title');
  private readonly submitButton = viewChild.required<ElementRef<HTMLButtonElement>>('submitButton');
  private readonly builder = inject(NonNullableFormBuilder);
  protected readonly priorities = priorities;
  protected readonly levels = levels;
  readonly task = input<Task>();
  readonly projects = input<readonly Project[]>([]);
  readonly labels = input<readonly Label[]>([]);
  readonly initialProjectId = input('');
  readonly initialTag = input('');
  readonly date = input('');
  readonly busy = input(false);
  readonly error = input('');
  readonly save = output<Draft>();
  readonly cancelled = output<void>();

  // One form per open task, independent of list refreshes and local date changes.
  protected readonly form = computed(() => {
    const task = this.task();
    return this.builder.group({
      title: task?.title ?? '',
      description: task?.description ?? '',
      priority: this.builder.control<Priority>(task?.priority ?? 'NORMAL'),
      dueDate: task ? (task.dueDate ?? '') : this.date(),
      category: task?.category ?? '',
      projectId: task ? (task.projectId ?? '') : this.initialProjectId(),
      recurrence: this.builder.control<Recurrence | ''>(task?.recurrence ?? ''),
      tags: task ? task.tags.join(', ') : this.initialTag(),
    });
  });

  constructor() {
    afterRenderEffect(() => {
      this.task();
      this.title().nativeElement.focus();
    });
    afterRenderEffect(() => {
      if (!this.error()) return;
      const button = this.submitButton().nativeElement;
      if (document.activeElement === button) button.scrollIntoView({ block: 'nearest' });
    });
  }

  projectId() {
    return this.form().controls.projectId.value;
  }

  protected projectOwner() {
    return this.projects().find((project) => project.id === this.projectId())?.ownerId;
  }

  protected needsDate() {
    const { recurrence, dueDate } = this.form().controls;
    return !!recurrence.value && !dueDate.value;
  }

  protected submit() {
    if (this.busy() || this.form().invalid || this.needsDate()) return;
    const data = this.form().getRawValue();
    this.save.emit({
      title: data.title.trim(),
      description: data.description.trim() || null,
      priority: data.priority,
      projectId: data.projectId || null,
      recurrence: data.recurrence || null,
      dueDate: data.dueDate || null,
      category: data.category.trim() || null,
      tags: data.tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    });
  }
}
