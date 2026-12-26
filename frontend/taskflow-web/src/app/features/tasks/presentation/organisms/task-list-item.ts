import { canEdit } from '../../domain/assignment';
import { Component, input, output } from '@angular/core';
import { CdkDrag, CdkDragHandle, CdkDragPlaceholder, CdkDragPreview } from '@angular/cdk/drag-drop';
import { LucideGripVertical } from '@lucide/angular';
import type { LabelIndex } from '@features/labels/domain/label';
import { Project } from '@features/projects/domain/project';
import { Task } from '../../domain/task';
import { MoveDate } from '../molecules/move-date';
import { Row } from '../molecules/row';
import { TaskAction, TaskMenu } from '../molecules/task-menu';

@Component({
  selector: 'app-task-list-item',
  imports: [
    Row,
    TaskMenu,
    MoveDate,
    LucideGripVertical,
    CdkDrag,
    CdkDragHandle,
    CdkDragPlaceholder,
    CdkDragPreview,
  ],
  template: `
    @let t = task();
    <ng-template #actions>
      <app-task-menu [task]="t" [selected]="selected()" (action)="action.emit($event)" />
    </ng-template>
    @let movable = calendar() && canEdit(t) && !!t.version;
    <div
      class="task-line"
      [class.movable]="movable"
      cdkDrag
      [cdkDragDisabled]="!movable || busy()"
      [cdkDragData]="t"
    >
      <ng-template cdkDragPlaceholder><span hidden></span></ng-template>
      <ng-template cdkDragPreview
        ><span class="drag-caption">{{ t.title }}</span></ng-template
      >
      @if (movable) {
        <span cdkDragHandle class="grip" title="Arrastrar a otro día" aria-hidden="true"
          ><svg lucideGripVertical></svg
        ></span>
      }
      <app-row
        [project]="project()"
        [labels]="labels()"
        [menu]="actions"
        [task]="t"
        [selected]="selected()"
        [busy]="busy()"
        [trash]="trash()"
        (pick)="action.emit({ kind: 'open' })"
        (restore)="restore.emit()"
        (complete)="action.emit({ kind: 'complete' })"
      />
      @if (movable) {
        <app-move-date [task]="t" [busy]="busy()" (move)="move.emit($event)" />
      }
    </div>
  `,
  styleUrl: './task-list-item.css',
})
export class TaskListItem {
  protected readonly canEdit = canEdit;
  readonly task = input.required<Task>();
  readonly project = input<Project>();
  readonly labels = input.required<LabelIndex>();
  readonly busy = input(false);
  readonly calendar = input(false);
  readonly selected = input(false);
  readonly trash = input(false);
  readonly action = output<TaskAction>();
  readonly restore = output<void>();
  readonly move = output<string>();
}
