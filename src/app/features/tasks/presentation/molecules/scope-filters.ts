import { Component, input, output } from '@angular/core';
import { Project } from '@features/projects/domain/project';
import { ProjectSelect } from './project-select';

@Component({
  selector: 'app-scope-filters',
  imports: [ProjectSelect],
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
        <select
          #tagChoice
          class="field"
          aria-label="Filtrar por etiqueta"
          [value]="tag()"
          (change)="changeScope.emit({ projectId: projectId(), tag: tagChoice.value })"
        >
          <option value="" [selected]="!tag()">Todas las etiquetas</option>
          @if (tag() && !labels().includes(tag())) {
            <option [value]="tag()" selected>{{ tag() }}</option>
          }
          @for (name of labels(); track name) {
            <option [value]="name" [selected]="tag() === name">{{ name }}</option>
          }
        </select>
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
    .scope select {
      flex: 1 1 10rem;
      min-width: 0;
      max-width: 18rem;
    }

    .scope button {
      min-height: 2.5rem;
    }

    @media (max-width: 540px) {
      .scope app-project-select,
      .scope select {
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
}
