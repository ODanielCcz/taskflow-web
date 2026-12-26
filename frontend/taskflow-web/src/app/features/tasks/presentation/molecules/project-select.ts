import { Component, computed, input, model } from '@angular/core';
import { Project } from '@features/projects/domain/project';
import { canReassign, isAssignmentOption } from '../../domain/assignment';

@Component({
  selector: 'app-project-select',
  template: `
    <label>
      <span [class.sr-only]="filter()">{{ filter() ? 'Filtrar por proyecto' : 'Proyecto' }}</span>
      <select
        class="field"
        #choice
        [disabled]="disabled() || locked()"
        [value]="value()"
        (change)="value.set(choice.value)"
      >
        <option value="" [selected]="!value()">
          {{ filter() ? 'Todos los proyectos' : 'Sin proyecto' }}
        </option>
        @if (filter()) {
          <option value="none" [selected]="value() === 'none'">Sin proyecto</option>
        }
        @if (unknown()) {
          <option [value]="value()" selected disabled>Proyecto no disponible</option>
        }
        @for (p of choices(); track p.id) {
          <option [value]="p.id" [selected]="p.id === value()">
            {{ p.name }}{{ p.role !== 'OWNER' ? ' · ' + (p.ownerName || 'Compartido') : ''
            }}{{ p.archived ? ' · Archivado' : '' }}
          </option>
        }
      </select>
    </label>
  `,
  styles: `
    :host,
    select,
    label {
      display: block;
      min-width: 0;
      max-width: 100%;
    }
    :host {
      overflow-wrap: anywhere;
    }
    select {
      text-overflow: ellipsis;
    }
  `,
})
export class ProjectSelect {
  readonly projects = input<readonly Project[]>([]);
  readonly mode = input<'filter' | 'assign'>('assign');
  readonly disabled = input(false);
  readonly value = model('');
  readonly allowReassignment = input(true);
  readonly originalId = input<string | null>();
  protected readonly filter = computed(() => this.mode() === 'filter');
  protected readonly locked = computed(
    () =>
      !this.filter() &&
      (!this.allowReassignment() || !canReassign(this.projects(), this.originalId())),
  );
  protected readonly choices = computed(() =>
    this.filter()
      ? this.projects()
      : this.projects().filter((project) => isAssignmentOption(project, this.originalId())),
  );
  protected readonly unknown = computed(
    () =>
      !!this.value() &&
      this.value() !== 'none' &&
      !this.choices().some((p) => p.id === this.value()),
  );
}
