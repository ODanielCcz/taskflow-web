import { ProgressBar } from '@shared/ui/atoms/progress-bar';
import { canEdit } from '../../domain/assignment';
import { RouterLink } from '@angular/router';
import type { LabelIndex } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { TaskLabels } from '../molecules/task-labels';
import { priorities } from '../priorities';
import { LoadingState } from '@shared/ui/molecules/loading-state';
import { Component, computed, input, model, output } from '@angular/core';
import { LucideBriefcase } from '@lucide/angular';
import { Item, Task } from '../../domain/task';

@Component({
  selector: 'app-detail',
  imports: [ProgressBar, LoadingState, LucideBriefcase, RouterLink, TaskLabels],
  template: ` @let t = task();
    <section class="stack">
      <h2 id="task-panel-title" tabindex="-1">{{ t.title }}</h2>
      <div class="flex flex-wrap gap-2">
        <span class="badge inline-flex gap-2 items-center"
          ><svg lucideBriefcase class="size-4"></svg>{{ t.category || 'Sin categoría' }}</span
        >
        @if (t.priority !== 'NORMAL') {
          <span class="badge">{{ priorities[t.priority] }}</span>
        }
        @if (t.recurrence) {
          <span class="badge">{{ rules[t.recurrence] }}</span>
        }
        @if (!canEdit(t)) {
          <span class="badge">Solo lectura</span>
        }
        <app-task-labels [tags]="t.tags" [project]="project()" [labels]="labels()" />
      </div>
      <p class="whitespace-pre-line">{{ t.description }}</p>
      <a class="text-mint" routerLink="/historial" [queryParams]="{ taskId: t.id }"
        >Ver historial de la tarea</a
      >
      <hr />
      @if (reading()) {
        <app-loading-state kind="detail" label="Cargando subtareas…" />
      }
      @for (i of items(); track i.id) {
        <div class="flex items-center gap-3">
          <label class="flex items-center gap-3 flex-1 min-w-0 min-h-11"
            ><input
              type="checkbox"
              class="check shrink-0"
              [attr.data-subtask-id]="i.id"
              [checked]="i.done"
              [disabled]="busy() || !canEdit(t)"
              (click)="$event.preventDefault(); check.emit(i)"
            />{{ i.title }}</label
          >
          @if (canEdit(t)) {
            <button
              class="icon min-h-11"
              [attr.aria-label]="'Eliminar ' + i.title"
              [disabled]="busy()"
              (click)="remove.emit(i)"
            >
              ×
            </button>
          }
        </div>
      }
      @if (items().length) {
        <div class="flex items-center gap-4">
          <app-progress-bar
            label="Avance"
            [description]="done() + ' de ' + items().length + ' subtareas completadas'"
            class="flex-1"
            [value]="done()"
            [total]="items().length"
          />{{ done() }}/{{ items().length }}
        </div>
      }
      @if (canEdit(t)) {
        <form class="flex gap-2" (submit)="$event.preventDefault(); add.emit(draftTitle())">
          <input
            class="field min-w-0"
            placeholder="Nueva subtarea"
            aria-label="Nueva subtarea"
            required
            maxlength="150"
            [value]="draftTitle()"
            (input)="draftTitle.set(title.value)"
            #title
          /><button class="btn btn-secondary" [disabled]="busy()">Añadir</button>
        </form>
      }
    </section>`,
})
export class Detail {
  protected readonly canEdit = canEdit;
  readonly project = input<Project>();
  readonly labels = input.required<LabelIndex>();
  protected readonly rules = { DAILY: 'Cada día', WEEKLY: 'Cada semana', MONTHLY: 'Cada mes' };
  task = input.required<Task>();
  items = input.required<Item[]>();
  reading = input(false);
  busy = input(false);

  readonly draftTitle = model.required<string>();
  readonly add = output<string>();
  remove = output<Item>();
  check = output<Item>();
  priorities = priorities;
  done = computed(() => this.items().filter((i) => i.done).length);
}
