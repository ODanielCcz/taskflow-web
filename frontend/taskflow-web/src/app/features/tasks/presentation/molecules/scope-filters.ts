import { Component, computed, input, output } from '@angular/core';
import { ChoiceField } from '@shared/ui/molecules/choice-field';
import { Project } from '@features/projects/domain/project';
import { ProjectSelect } from './project-select';

@Component({
  selector: 'app-scope-filters',
  imports: [ProjectSelect, ChoiceField],
  template: `
    <div class="scope">
      @if (projects().length || projectId()) {
        <app-project-select
          mode="filter"
          [projects]="projects()"
          [value]="projectId()"
          (valueChange)="changeScope.emit({ projectId: $event, tag: tag() })"
        />
      }
      @if (labels().length || tag()) {
        <app-choice-field
          label="Filtrar por etiqueta"
          emptyLabel="Todas las etiquetas"
          [choices]="tagChoices()"
          [value]="tag()"
          (valueChange)="changeScope.emit({ projectId: projectId(), tag: $event })"
        />
      }
      @if (projectId() || tag()) {
        <button class="text-mint" (click)="changeScope.emit({ projectId: '', tag: '' })">
          Mostrar todas
        </button>
      }
    </div>
  `,
  styles: `
    .scope {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
    }

    .scope app-project-select,
    .scope app-choice-field {
      flex: 1 1 10rem;
      min-width: 0;
      max-width: 18rem;
    }

    .scope button {
      min-height: 2.5rem;
    }

    @media (max-width: 540px) {
      .scope app-project-select,
      .scope app-choice-field {
        max-width: 100%;
      }
    }
  `,
})
export class ScopeFilters {
  readonly projects = input.required<readonly Project[]>();
  readonly labels = input.required<readonly string[]>();
  readonly projectId = input('');
  readonly tag = input('');
  readonly changeScope = output<{ projectId: string; tag: string }>();
  protected readonly tagChoices = computed(() =>
    this.labels().map((label) => ({ value: label, label })),
  );
}
