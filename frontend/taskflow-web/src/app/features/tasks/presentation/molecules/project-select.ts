import { Component, computed, input, model } from '@angular/core';
import { Project } from '@features/projects/domain/project';
import { projectOptions } from '@features/projects/presentation/project-options';
import { ChoiceField } from '@shared/ui/molecules/choice-field';
import { canReassign, isAssignmentOption } from '../../domain/assignment';

@Component({
  selector: 'app-project-select',
  imports: [ChoiceField],
  template: `
    <app-choice-field
      [label]="filter() ? 'Filtrar por proyecto' : 'Proyecto'"
      [showLabel]="!filter()"
      [emptyLabel]="filter() ? 'Todos los proyectos' : 'Sin proyecto'"
      missingLabel="Proyecto no disponible"
      [choices]="choices()"
      [disabled]="disabled() || locked()"
      [(value)]="value"
    />
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      max-width: 100%;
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
  protected readonly choices = computed(() => {
    const projects = this.projects();
    if (this.filter()) {
      return [{ value: 'none', label: 'Sin proyecto' }, ...projectOptions(projects)];
    }
    return projectOptions(
      projects.filter((project) => isAssignmentOption(project, this.originalId())),
    );
  });
}
