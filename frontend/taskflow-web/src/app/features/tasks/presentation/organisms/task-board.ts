import { Component, computed, input, output } from '@angular/core';
import { CdkDrag, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { CdkContextMenuTrigger } from '@angular/cdk/menu';
import { MenuButton } from '@shared/ui/atoms/menu-button';
import { Label } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { TaskLabels } from '../molecules/task-labels';
import { Priority, Task } from '../../domain/task';
import { TaskAction, TaskMenu } from '../molecules/task-menu';
import { levels, priorities } from '../priorities';

@Component({
  selector: 'app-task-board',
  imports: [
    CdkDrag,
    CdkDropList,
    CdkDropListGroup,
    CdkContextMenuTrigger,
    MenuButton,
    TaskMenu,
    TaskLabels,
  ],
  host: { class: 'stack' },
  styleUrl: './task-board.css',
  template: `
    <p class="text-muted">Arrastra una tarea o edita su prioridad.</p>
    <div class="board" cdkDropListGroup>
      @for (c of columns(); track c.level) {
        <section
          cdkDropList
          cdkDropListSortingDisabled
          (cdkDropListDropped)="$event.isPointerOverContainer && move($event.item.data, c.level)"
        >
          <h3>{{ priorities[c.level] }} ({{ c.rows.length }})</h3>
          @for (t of c.rows; track t.id) {
            <ng-template #actions>
              <app-task-menu
                [task]="t"
                [selected]="selected() === t.id"
                (action)="action.emit({ task: t, action: $event })"
              />
            </ng-template>
            <div
              class="card"
              cdkDrag
              [cdkDragData]="t"
              [cdkDragDisabled]="busy() || t.editable === false"
              [cdkDragStartDelay]="{ touch: 220, mouse: 0 }"
              [cdkContextMenuTriggerFor]="actions"
              [cdkContextMenuDisabled]="busy() || t.editable === false"
            >
              <button
                class="flex-1 text-left min-w-0"
                [attr.aria-label]="t.title"
                (click)="action.emit({ task: t, action: { kind: 'open' } })"
              >
                {{ t.title }}<small class="block">{{ t.category }} {{ t.dueDate }}</small>
                <app-task-labels
                  [project]="byId().get(t.projectId ?? '')"
                  [labels]="labels()"
                  [tags]="t.tags"
                  [compact]="true"
                />
              </button>
              @if (t.editable === false) {
                <small>Solo lectura</small>
              } @else {
                <app-menu-button
                  [panel]="actions"
                  [disabled]="busy()"
                  [label]="'Acciones de ' + t.title"
                />
              }
            </div>
          }
        </section>
      }
    </div>
  `,
})
export class TaskBoard {
  readonly projects = input<readonly Project[]>([]);
  readonly labels = input<readonly Label[]>([]);
  protected readonly byId = computed(
    () => new Map(this.projects().map((project) => [project.id, project])),
  );
  readonly tasks = input.required<Task[]>();
  readonly selected = input<string | null>(null);
  readonly busy = input(false);
  readonly action = output<{ task: Task; action: TaskAction }>();
  protected readonly priorities = priorities;
  protected readonly columns = computed(() =>
    levels.map((level) => ({ level, rows: this.tasks().filter((t) => t.priority === level) })),
  );

  protected move(task: Task, level: Priority) {
    this.action.emit({ task, action: { kind: 'priority', level } });
  }
}
